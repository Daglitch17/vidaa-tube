"""The bridge's HTTP server: the TV app's files, a small JSON API, the video bytes and the TV's logs.

Everything answers with Access-Control-Allow-Origin: * so a copy of the app served elsewhere (a GitHub Pages
build, a computer's browser during development) can use the bridge too. A copy on https can only use a bridge on
https: with a certificate (--certificado/--clave, see bridge/https.sh) the bridge speaks https on its port.
"""

import json
import mimetypes
import os
import posixpath
import re
import sys
import socket
import ssl
import threading
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from . import dash, innertube
from . import ytdlp
from .account import Account
from .inbox import Inbox, parse_shared
from .innertube import YTError
from .net import NetworkError

VERSION = "0.9.0"
CHUNK = 64 * 1024
STATUS_OF = {"network": 502, "blocked": 503, "age": 403, "unavailable": 404, "bad": 502, "auth": 401, "login": 401}
HLS_HOSTS = (".googlevideo.com", ".youtube.com")

mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("application/dash+xml", ".mpd")
mimetypes.add_type("application/manifest+json", ".webmanifest")


def lan_ip():
    """This machine's address on the local network (no packet is sent)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


class TTLCache(object):
    def __init__(self, ttl, size=256):
        self.ttl, self.size = ttl, size
        self._data = {}
        self._lock = threading.Lock()

    def get(self, key):
        with self._lock:
            entry = self._data.get(key)
            if entry and entry[0] > time.time():
                return entry[1]
            return None

    def put(self, key, value):
        with self._lock:
            if len(self._data) >= self.size:
                for old in sorted(self._data, key=lambda k: self._data[k][0])[: self.size // 4]:
                    self._data.pop(old, None)
            self._data[key] = (time.time() + self.ttl, value)
        return value


class Bridge(object):
    """What the handlers share."""

    def __init__(self, upstream, app_dir, hl="es", gl="MX", log_dir=None, quiet=False, mock=False,
                 account_path=None, ytdlp_mode="auto", cookies_file="", cookies_browser=""):
        self.upstream = upstream
        self.app_dir = os.path.abspath(app_dir)
        self.quiet = quiet
        self.mock = mock
        self.yt = innertube.InnerTube(upstream, hl=hl, gl=gl, log=self.log)
        # one YouTube account per profile of the TV (Ajustes › Perfiles): the first one in cuenta.json, the others
        # in cuenta-<perfil>.json next to it
        self.account_path = account_path
        self.account = Account(upstream, account_path, log=self.log)
        self.accounts = {"": self.account}
        self.accounts_lock = threading.Lock()
        self.inbox = Inbox()                 # what a phone sends to the TV (/enviar)
        if not mock:  # demo mode has no internet for yt-dlp
            self.yt.ytdlp = ytdlp.YtDlp(upstream, cookies_file=cookies_file, cookies_browser=cookies_browser,
                                        log=self.log)
        self.yt.ytdlp_mode = ytdlp_mode
        self.tracking = TTLCache(6 * 3600)
        self.pages = TTLCache(600)
        self.feeds = TTLCache(900)   # a channel's public feed is read again after 15 minutes (Playtube)
        self.pool = ThreadPoolExecutor(max_workers=6)
        # the followed channels' feeds two at a time: a burst of requests is what YouTube's bot check looks for
        self.feed_pool = ThreadPoolExecutor(max_workers=2)
        self.started = time.time()
        self.lan_url = ""
        self.log_file = None
        if log_dir:
            os.makedirs(log_dir, exist_ok=True)
            self.log_file = os.path.join(log_dir, "tv-%s.jsonl" % time.strftime("%Y-%m-%d"))

    def account_for(self, profile):
        """The YouTube account of a profile of the TV ("" or "main": the first one)."""
        profile = profile if profile and PROFILE.match(profile) and profile != "main" else ""
        with self.accounts_lock:
            acct = self.accounts.get(profile)
            if acct is None:
                path = None
                if self.account_path:
                    path = os.path.join(os.path.dirname(self.account_path), "cuenta-%s.json" % profile)
                acct = self.accounts[profile] = Account(self.upstream, path, log=self.log)
            return acct

    def log(self, message):
        if not self.quiet:
            print("[puente] %s" % message, flush=True)

    def tv_log(self, entries):
        for entry in entries:
            kind = entry.get("kind", "log")
            data = entry.get("data")
            text = data if isinstance(data, str) else json.dumps(data, ensure_ascii=False)
            if not self.quiet:
                print("[TV] %-14s %s" % (kind, text[:2000]), flush=True)
        if self.log_file:
            with open(self.log_file, "a", encoding="utf-8") as fh:
                for entry in entries:
                    fh.write(json.dumps(entry, ensure_ascii=False) + "\n")


PROFILE = re.compile(r"^[a-z0-9]{1,16}$")
TV_ID = re.compile(r"^[A-Za-z0-9]{4,32}$")
WEB_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "web")
WEB_FILES = {"/enviar": "enviar.html", "/enviar.webmanifest": "enviar.webmanifest", "/enviar-sw.js": "enviar-sw.js"}


def _first(query, name, default=""):
    values = query.get(name)
    return values[0] if values else default


def _int(value, default):
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


class Handler(BaseHTTPRequestHandler):
    server_version = "VidaaTubeBridge/" + VERSION
    protocol_version = "HTTP/1.1"
    bridge = None  # set by make_server

    # -- helpers -------------------------------------------------------------------------------------------------

    def log_message(self, fmt, *args):  # the default prints every request: too noisy for a terminal
        pass

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Range")
        self.send_header("Access-Control-Allow-Methods", "GET, HEAD, POST, OPTIONS")
        self.send_header("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges")
        # a page on the internet (GitHub Pages) asking a device at home: newer Chromium checks this first
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def _send(self, status, body, content_type, extra=None):
        data = body.encode("utf-8") if isinstance(body, str) else body
        self.send_response(status)
        self._cors()
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        for key, value in (extra or {}).items():
            self.send_header(key, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def _json(self, value, status=200):
        self._send(status, json.dumps(value, ensure_ascii=False), "application/json; charset=utf-8")

    def _error(self, kind, message, status=None):
        self._json({"error": {"kind": kind, "message": message}}, status or STATUS_OF.get(kind, 500))

    def _body(self, limit=256 * 1024):
        length = _int(self.headers.get("Content-Length"), 0)
        return self.rfile.read(min(length, limit)) if length > 0 else b""

    # -- methods -------------------------------------------------------------------------------------------------

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_HEAD(self):
        self.do_GET()

    def do_POST(self):
        url = urllib.parse.urlparse(self.path)
        query = urllib.parse.parse_qs(url.query)
        path = url.path
        try:
            if url.path == "/__log":
                try:
                    entries = json.loads(self._body().decode("utf-8", "replace"))
                except ValueError:
                    entries = []
                self.bridge.tv_log(entries if isinstance(entries, list) else [entries])
                return self._send(204, b"", "text/plain")
            if url.path == "/api/send":
                return self.send_to_tv(self._body(16 * 1024), query)
            if path.startswith("/api/account") or path in ("/api/rate", "/api/subscribe", "/api/watch",
                                                           "/api/watchlater"):
                self._body()
                return self.account_post(path, query)
            if url.path == "/api/sb/viewed":
                uuid = _first(query, "uuid")
                self._body()
                if uuid:
                    self.bridge.pool.submit(self.bridge.yt.segment_viewed, uuid)
                return self._send(204, b"", "text/plain")
            return self._error("unavailable", "no such endpoint", 404)
        except YTError as err:
            self.bridge.log("%s -> %s: %s" % (path, err.kind, err.message))
            return self._error(err.kind, err.message)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_GET(self):
        url = urllib.parse.urlparse(self.path)
        query = urllib.parse.parse_qs(url.query)
        path = url.path
        try:
            if path.startswith("/vp/"):
                return self.proxy(path)
            if path.startswith("/hlsp/"):
                return self.hls_proxy(path, query)
            if path.startswith("/api/"):
                return self.api(path, query)
            if path in WEB_FILES:
                return self.web(WEB_FILES[path])
            return self.static(path)
        except YTError as err:
            self.bridge.log("%s -> %s: %s" % (path, err.kind, err.message))
            return self._error(err.kind, err.message)
        except (BrokenPipeError, ConnectionResetError):
            pass  # the TV went elsewhere
        except Exception as err:  # keep the bridge alive whatever happens
            self.bridge.log("%s -> error interno: %r" % (path, err))
            try:
                return self._error("bad", "error interno del puente: %s" % err, 500)
            except Exception:
                pass

    # -- API -----------------------------------------------------------------------------------------------------

    def api(self, path, query):
        b = self.bridge
        yt = b.yt
        # the TV's language and country (Ajustes › Idioma, País) for everything this request asks YouTube
        yt.use_locale(_first(query, "hl") or None, _first(query, "gl") or None)
        loc = yt.locale()
        acct = b.account_for(_first(query, "profile"))
        if path == "/api/inbox":
            tv = _first(query, "tv")
            if not TV_ID.match(tv):
                return self._error("bad", "falta tv", 400)
            return self._json(b.inbox.wait(tv, _int(_first(query, "since"), -1), timeout=25))
        if path == "/api/status":
            return self._json({"name": "VidaaTube", "bridge": True, "version": VERSION, "mock": b.mock,
                               "inbox": True, "profiles": True,
                               "https": isinstance(self.connection, ssl.SSLSocket),
                               "lan": b.lan_url, "hl": yt.hl, "gl": yt.gl, "uptime": int(time.time() - b.started),
                               "adsBlocked": yt.stats.as_dict(),
                               "ytdlp": yt.ytdlp.describe() if yt.ytdlp else {"available": False}})
        if path == "/api/search":
            q, cont = _first(query, "q").strip(), _first(query, "cont") or None
            if not q and not cont:
                return self._json({"items": [], "cont": None})
            params = innertube.SEARCH_VIDEOS_ONLY if _first(query, "videos") == "1" else None
            key = ("search", q, params, cont, loc)
            page = b.pages.get(key) or b.pages.put(key, yt.search(q, params, cont))
            return self._json(page)
        if path == "/api/suggest":
            q = _first(query, "q").strip()
            return self._json({"suggestions": yt.suggestions(q) if q else []})
        if path == "/api/channel":
            cid, tab, cont = _first(query, "id"), _first(query, "tab", "videos"), _first(query, "cont") or None
            if not cid:
                return self._error("bad", "falta id", 400)
            key = ("channel", cid, tab, cont, loc)
            page = b.pages.get(key) or b.pages.put(key, yt.channel(cid, tab, cont))
            return self._json(page)
        if path == "/api/next":
            vid = _first(query, "id")
            key = ("next", vid, loc)
            page = b.pages.get(key) or b.pages.put(key, yt.next(vid))
            return self._json(page)
        if path == "/api/feed":
            ids = [i for i in _first(query, "ids").split(",") if i][:40]
            return self._json({"items": self.feed(ids)})
        if path == "/api/video":
            return self.video(query)
        m = re.match(r"^/api/manifest/([A-Za-z0-9_-]{11})\.mpd$", path)
        if m:
            return self.manifest(m.group(1), query)
        if path == "/api/sb":
            vid = _first(query, "id")
            cats = [c for c in _first(query, "cats").split(",") if c] or None
            return self._json({"segments": yt.segments(vid, cats)})
        if path == "/api/captions":
            return self.captions(query)
        if path == "/api/account":
            return self._json(acct.status())
        if path == "/api/account/poll":
            return self._json(acct.poll(yt.account_name))
        if path == "/api/feed/account":
            fid, cont = _first(query, "id"), _first(query, "cont") or None
            if fid not in innertube.ACCOUNT_FEEDS:
                return self._error("bad", "feed no válido", 400)
            return self._json(acct.with_token(lambda t: yt.account_feed(fid, t, cont)))
        if path == "/api/playlist":
            pid, cont = _first(query, "id"), _first(query, "cont") or None
            if not re.match(r"^[A-Za-z0-9_-]{2,64}$", pid):
                return self._error("bad", "lista no válida", 400)
            if acct.signed_in():
                return self._json(acct.with_token(lambda t: yt.playlist(pid, t, cont)))
            key = ("playlist", pid, cont, loc)
            page = b.pages.get(key) or b.pages.put(key, yt.playlist(pid, None, cont))
            return self._json(page)
        if path == "/api/state":
            vid = _first(query, "id")
            return self._json(acct.with_token(lambda t: yt.video_state(vid, t)))
        if path == "/api/votes":
            return self._json(yt.votes(_first(query, "id")))
        if path == "/api/branding":
            ids = [i for i in _first(query, "ids").split(",") if re.match(r"^[A-Za-z0-9_-]{11}$", i)][:40]
            found = {}
            for vid, value in zip(ids, b.pool.map(yt.branding, ids)):
                if value and (value["title"] or value["thumbTime"] is not None):
                    found[vid] = value
            return self._json(found)
        m = re.match(r"^/api/hls/([A-Za-z0-9_-]{11})\.m3u8$", path)
        if m:
            return self.hls_master(m.group(1))
        return self._error("unavailable", "no such endpoint", 404)

    def feed(self, ids):
        b = self.bridge

        def one(cid):
            cached = b.feeds.get(cid)
            if cached is not None:
                return cached
            try:
                return b.feeds.put(cid, b.yt.channel_feed(cid))
            except YTError as err:
                b.log("feed %s: %s" % (cid, err.message))
                return []

        items = []
        for result in b.feed_pool.map(one, ids):
            items.extend(result)
        items.sort(key=lambda v: v.get("publishedAt") or "", reverse=True)
        return items[:120]

    def _stream_args(self, query):
        maxh = max(144, min(_int(_first(query, "maxh"), 1080), 4320))
        codec = _first(query, "codec", "avc1")
        return maxh, codec if codec in ("avc1", "vp9") else "avc1"

    def video(self, query):
        vid = _first(query, "id")
        if not re.match(r"^[A-Za-z0-9_-]{11}$", vid):
            return self._error("bad", "id de video no válido", 400)
        maxh, codec = self._stream_args(query)
        chosen = self.bridge.yt.streams(vid, maxh, codec, fresh=_first(query, "fresh") == "1")
        reply = chosen["reply"]
        loc = "&hl=%s&gl=%s" % self.bridge.yt.locale()      # the addresses below reach this same answer
        dash_url = None
        if chosen["mode"] == "dash":
            dash_url = "/api/manifest/%s.mpd?maxh=%d&codec=%s%s" % (vid, maxh, codec, loc)
        progressive = None
        if chosen["muxed"]:
            progressive = "/vp/%s/%d" % (vid, chosen["muxed"]["itag"])
        captions = [{"lang": c["lang"], "name": c["name"], "auto": c["auto"],
                     "url": "/api/captions?id=%s&i=%d%s" % (vid, i, loc)} for i, c in enumerate(reply.get("captions") or [])]
        self.bridge.log("video %s: %s, %s %sp" % (vid, chosen["client"], chosen["mode"], chosen["height"]))
        return self._json({
            "id": vid, "title": reply["title"], "description": reply["description"], "channel": reply["channel"],
            "channelId": reply["channelId"], "duration": reply["duration"], "live": reply["live"],
            "client": chosen["client"], "mode": chosen["mode"], "height": chosen["height"],
            "heights": [f["height"] for f in chosen["video"]], "codec": codec,
            "videoCodec": chosen["video"][0]["codecs"] if chosen["video"] else "",
            "dash": dash_url, "progressive": progressive,
            "hls": "/api/hls/%s.m3u8?%s" % (vid, loc[1:]) if reply.get("hls") else None,
            "captions": captions, "adsBlocked": chosen.get("videoAds", 0),
            "storyboard": reply.get("storyboard") if not reply.get("live") else None,
        })

    def manifest(self, vid, query):
        maxh, codec = self._stream_args(query)
        chosen = self.bridge.yt.streams(vid, maxh, codec)
        if chosen["mode"] != "dash":
            return self._error("unavailable", "este video no tiene streams separados", 404)
        mpd = dash.build_mpd(vid, chosen, lambda fmt: "/vp/%s/%d" % (vid, fmt["itag"]))
        return self._send(200, mpd, "application/dash+xml")

    def captions(self, query):
        vid, index = _first(query, "id"), _int(_first(query, "i"), -1)
        tracks, hl = [], self.bridge.yt.locale()[0]
        for key, entry in list(self.bridge.yt._players.items()):
            if key[0] == vid and (not tracks or key[3] == hl):           # the answer in this language first
                tracks = entry[1]["reply"].get("captions") or []
        if not (0 <= index < len(tracks)):
            return self._error("unavailable", "subtítulos no encontrados", 404)
        return self._send(200, self.bridge.yt.captions(tracks[index]["url"]), "text/vtt; charset=utf-8")

    # -- the account ---------------------------------------------------------------------------------------------

    def account_post(self, path, query):
        b, yt = self.bridge, self.bridge.yt
        acct = b.account_for(_first(query, "profile"))
        if path == "/api/account/start":
            return self._json(acct.start())
        if path == "/api/account/signout":
            b.pool.submit(acct.sign_out)
            return self._json({"signedIn": False, "name": ""})
        if path == "/api/rate":
            vid, rating = _first(query, "id"), _first(query, "r", "none")
            acct.with_token(lambda t: yt.rate(vid, rating, t))
            return self._json({"rating": rating})
        if path == "/api/subscribe":
            cid, on = _first(query, "channel"), _first(query, "on") == "1"
            acct.with_token(lambda t: yt.set_subscribed(cid, on, t))
            return self._json({"subscribed": on})
        if path == "/api/watchlater":
            vid = _first(query, "id")
            if not re.match(r"^[A-Za-z0-9_-]{11}$", vid):
                raise YTError("bad", "id de video no válido")
            acct.with_token(lambda t: yt.watch_later(vid, t))
            return self._json({"saved": True})
        if path == "/api/watch":
            return self._json(self.watch(query))
        return self._error("unavailable", "no such endpoint", 404)

    def watch(self, query):
        """Your YouTube history: the start of a video, then the parts watched (as YouTube's TV app reports them)."""
        b, yt = self.bridge, self.bridge.yt
        acct = b.account_for(_first(query, "profile"))
        vid, cpn = _first(query, "id"), _first(query, "cpn")
        if not re.match(r"^[A-Za-z0-9_-]{11}$", vid) or not re.match(r"^[A-Za-z0-9_-]{8,32}$", cpn):
            raise YTError("bad", "reporte no válido")
        key = (vid, cpn)
        tracking = b.tracking.get(key)
        if tracking is None:
            tracking = b.tracking.put(key, acct.with_token(lambda t: yt.playback_tracking(vid, t, cpn)))

        def secs(name):
            try:
                return "%.3f" % max(0.0, float(_first(query, name, "0")))
            except ValueError:
                return "0.000"

        if _first(query, "event") == "start":
            base = tracking["playback"]
            extra = "&cmt=" + secs("t")
        else:
            base = tracking["watchtime"]
            extra = "&cmt=%s&st=%s&et=%s&state=%s" % (secs("et"), secs("st"), secs("et"),
                                                     "paused" if _first(query, "state") == "paused" else "playing")
        if not base:
            return {"sent": False}
        url = base + ("&" if "?" in base else "?") + "ver=2&cpn=" + cpn + extra
        acct.with_token(lambda t: yt.report(url, t))
        return {"sent": True}

    # -- live streams (HLS), through the bridge: the TV's player needs CORS on every playlist and segment ----------

    def _hls_rewrite(self, vid, text, base):
        def proxied(u):
            return "/hlsp/%s?u=%s" % (vid, urllib.parse.quote(urllib.parse.urljoin(base, u), safe=""))
        out = []
        for line in text.splitlines():
            stripped = line.strip()
            if not stripped:
                continue
            if stripped.startswith("#"):
                out.append(re.sub(r'URI="([^"]+)"', lambda m: 'URI="%s"' % proxied(m.group(1)), line))
            else:
                out.append(proxied(stripped))
        return "\n".join(out) + "\n"

    def hls_master(self, vid):
        url, ua = self.bridge.yt.stream_hls(vid)
        if not url:
            chosen = self.bridge.yt.streams(vid)
            url, ua = (chosen["reply"].get("hls"), chosen["ua"])
        if not url:
            return self._error("unavailable", "este video no es una transmisión en vivo", 404)
        reply = self.bridge.upstream.request("GET", url, {"User-Agent": ua})
        if not reply.ok():
            return self._error("unavailable", "YouTube respondió %d a la lista en vivo" % reply.status, 502)
        return self._send(200, self._hls_rewrite(vid, reply.text(), url), "application/vnd.apple.mpegurl")

    def hls_proxy(self, path, query):
        vid = path[len("/hlsp/"):]
        target = _first(query, "u")
        host = urllib.parse.urlparse(target).hostname or ""
        if not re.match(r"^[A-Za-z0-9_-]{11}$", vid) or not target.startswith("https://") or \
                not host.endswith(HLS_HOSTS):
            return self._error("bad", "dirección no permitida", 400)
        ua = self.bridge.yt.stream_hls(vid)[1] or innertube.WEB_UA
        if ".m3u8" in target or "/hls_playlist/" in target or "/playlist/" in target:
            reply = self.bridge.upstream.request("GET", target, {"User-Agent": ua})
            if not reply.ok():
                return self._error("unavailable", "lista: HTTP %d" % reply.status, reply.status)
            return self._send(200, self._hls_rewrite(vid, reply.text(), target), "application/vnd.apple.mpegurl")
        headers = {"User-Agent": ua}
        if self.headers.get("Range"):
            headers["Range"] = self.headers["Range"]
        try:
            status, hdrs, body = self.bridge.upstream.open_stream(target, headers)
        except NetworkError as err:
            return self._error("network", str(err))
        try:
            self.send_response(status)
            self._cors()
            for name in ("content-type", "content-length", "content-range", "accept-ranges"):
                if name in hdrs:
                    self.send_header(name.title(), hdrs[name])
            if "content-length" not in hdrs:
                self.send_header("Connection", "close")
                self.close_connection = True
            self.end_headers()
            while True:
                chunk = body.read(CHUNK)
                if not chunk:
                    break
                self.wfile.write(chunk)
        finally:
            body.close()

    # -- video bytes ---------------------------------------------------------------------------------------------

    def proxy(self, path):
        m = re.match(r"^/vp/([A-Za-z0-9_-]{11})/(\d+)$", path)
        if not m:
            return self._error("bad", "dirección no válida", 400)
        vid, itag = m.group(1), int(m.group(2))
        fmt, ua = self.bridge.yt.stream_format(vid, itag)
        if fmt is None:
            return self._error("unavailable", "stream vencido: vuelve a abrir el video", 410)
        headers = dict(fmt.get("headers") or {})
        headers["User-Agent"] = ua
        if self.headers.get("Range"):
            headers["Range"] = self.headers["Range"]
        try:
            status, hdrs, body = self.bridge.upstream.open_stream(fmt["url"], headers)
        except NetworkError as err:
            return self._error("network", str(err))
        try:
            if status == 403:
                self.bridge.yt.forget(vid)
                self.bridge.log("video %s itag %d: YouTube respondió 403" % (vid, itag))
            self.send_response(status)
            self._cors()
            for name in ("content-type", "content-length", "content-range", "accept-ranges", "last-modified"):
                if name in hdrs:
                    self.send_header(name.title(), hdrs[name])
            if "content-length" not in hdrs:
                self.send_header("Connection", "close")
                self.close_connection = True
            self.end_headers()
            if self.command == "HEAD":
                return
            while True:
                chunk = body.read(CHUNK)
                if not chunk:
                    break
                self.wfile.write(chunk)
        finally:
            body.close()

    # -- the app's files -----------------------------------------------------------------------------------------

    def mock_picture(self, path):
        """Demo mode's thumbnails: a coloured card with the video's number (no network needed)."""
        m = re.match(r"^/mock/sb/(M\d{1,3})\.jpg$", path)
        if m:  # the seek previews made by ffmpeg
            media = getattr(self.bridge.upstream, "media", None)
            sheet = os.path.join(media.folder, "sb", m.group(1) + ".jpg") if media else ""
            if not sheet or not os.path.exists(sheet):
                return self._error("unavailable", "sin vista previa", 404)
            with open(sheet, "rb") as fh:
                return self._send(200, fh.read(), "image/jpeg")
        name = path.rsplit("/", 1)[-1].split(".")[0]
        seed = sum(ord(c) for c in name)
        hue = seed * 47 % 360
        label = name[-4:] if name[-4:].isdigit() else ""
        if path.startswith("/mock/avatar"):
            svg = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 88 88"><circle cx="44" cy="44" r="44" '
                   'fill="hsl(%d,55%%,45%%)"/><circle cx="44" cy="34" r="14" fill="#fff" opacity=".8"/>'
                   '<ellipse cx="44" cy="74" rx="26" ry="18" fill="#fff" opacity=".8"/></svg>' % hue)
        else:
            svg = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><defs><linearGradient id="g" '
                   'x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(%d,60%%,42%%)"/><stop offset="1" '
                   'stop-color="hsl(%d,60%%,22%%)"/></linearGradient></defs><rect width="320" height="180" '
                   'fill="url(#g)"/><circle cx="160" cy="90" r="34" fill="#000" opacity=".25"/><path d="M150 72 '
                   'L176 90 L150 108Z" fill="#fff"/><text x="16" y="164" font-family="sans-serif" font-size="22" '
                   'fill="#fff" opacity=".85">#%s</text></svg>' % (hue, (hue + 40) % 360, label))
        return self._send(200, svg, "image/svg+xml")

    # -- sending from a phone (/enviar) -------------------------------------------------------------------------

    def web(self, name):
        """The phone's page, its manifest (so Android offers it in YouTube's Share) and its service worker."""
        ctype = mimetypes.guess_type(name)[0] or "text/html"
        if ctype.startswith("text/") or ctype.endswith("javascript") or ctype.endswith("json"):
            ctype += "; charset=utf-8"
        with open(os.path.join(WEB_DIR, name), "rb") as fh:
            data = fh.read()
        extra = {"Service-Worker-Allowed": "/enviar"} if name.endswith(".js") else None
        return self._send(200, data, ctype, extra)

    def send_to_tv(self, body, query):
        try:
            doc = json.loads(body.decode("utf-8", "replace")) if body else {}
        except ValueError:
            doc = {}
        text = doc.get("text") if isinstance(doc, dict) else ""
        text = text or _first(query, "text")
        try:
            item = parse_shared(text if isinstance(text, str) else "")
        except ValueError as err:
            return self._error("bad", str(err), 400)
        if not item:
            return self._error("bad", "no hay nada que mandar", 400)
        self.bridge.inbox.send(item)
        self.bridge.log("celular -> TV: %s" % json.dumps(item, ensure_ascii=False))
        return self._json({"ok": True, "item": item, "tvs": self.bridge.inbox.listening()})

    def static(self, path):
        if self.bridge.mock and path.startswith("/mock/"):
            return self.mock_picture(path)
        rel = posixpath.normpath(urllib.parse.unquote(path)).lstrip("/")
        if rel in ("", "."):
            rel = "index.html"
        full = os.path.abspath(os.path.join(self.bridge.app_dir, *rel.split("/")))
        if not full.startswith(self.bridge.app_dir + os.sep) and full != self.bridge.app_dir:
            return self._error("bad", "ruta no válida", 400)
        if os.path.isdir(full):
            full = os.path.join(full, "index.html")
        if not os.path.isfile(full):
            return self._error("unavailable", "no existe", 404)
        ctype = mimetypes.guess_type(full)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
            ctype += "; charset=utf-8"
        with open(full, "rb") as fh:
            data = fh.read()
        return self._send(200, data, ctype)


# The TV closes connections whenever it likes: an idle keep-alive connection, a video segment it no longer wants
# (a seek, another quality), the app closed. That is normal, not an error worth a traceback in the terminal.
GONE = (ConnectionResetError, BrokenPipeError, ConnectionAbortedError, TimeoutError, ssl.SSLError, socket.timeout)


class TLS(object):
    """The certificate for https, read again when its files change (Let's Encrypt renews it every few weeks)."""

    def __init__(self, cert, key):
        self.cert, self.key = cert, key
        self.lock = threading.Lock()
        self.stamp = None
        self.ctx = None
        self.checked = 0
        self.context()                      # a bad certificate stops the bridge at start, with its error

    def _stamp(self):
        return tuple(os.path.getmtime(f) for f in (self.cert, self.key))

    def context(self):
        with self.lock:
            now = time.time()
            if self.ctx is not None and now - self.checked < 60:
                return self.ctx
            self.checked = now
            try:
                stamp = self._stamp()
            except OSError:
                return self.ctx
            if stamp != self.stamp:
                ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
                ctx.load_cert_chain(self.cert, self.key)
                self.ctx, self.stamp = ctx, stamp
            return self.ctx

    def names(self):
        """The names the certificate is for (to show the right address)."""
        try:
            info = ssl._ssl._test_decode_cert(self.cert)        # stdlib, no extra package
            return [v for k, v in info.get("subjectAltName", ()) if k == "DNS"]
        except Exception:
            return []


class BridgeServer(ThreadingHTTPServer):
    daemon_threads = True
    tls = None

    def get_request(self):
        sock, addr = ThreadingHTTPServer.get_request(self)
        if self.tls is not None:
            # the handshake happens in the request's own thread (finish_request), never in the accepting one
            sock = self.tls.context().wrap_socket(sock, server_side=True, do_handshake_on_connect=False)
        return sock, addr

    def finish_request(self, request, client_address):
        if isinstance(request, ssl.SSLSocket):
            request.settimeout(20)
            request.do_handshake()
            request.settimeout(None)
        ThreadingHTTPServer.finish_request(self, request, client_address)

    def handle_error(self, request, client_address):
        if isinstance(sys.exc_info()[1], GONE):
            return
        ThreadingHTTPServer.handle_error(self, request, client_address)


def make_server(bridge, host="0.0.0.0", port=8787, cert="", key=""):
    handler = type("BoundHandler", (Handler,), {"bridge": bridge})
    httpd = BridgeServer((host, port), handler)
    if cert:
        httpd.tls = TLS(cert, key or cert)
    return httpd
