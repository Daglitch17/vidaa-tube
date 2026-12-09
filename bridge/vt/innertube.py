"""YouTube's own API (InnerTube), asked the way Playtube asks it.

Playtube (LowganDev/PlaytubePS4, src/youtube/client.cpp, December 2026) reads pages with the WEB client and
asks for a video's streams with clients that give plain addresses (no signature to decipher, no PO token):
VISIONOS, then ANDROID_VR, then IOS and ANDROID for their 360p file with sound. A client refused by the bot
check rests 10 minutes; a stream address is tried before it is used (the first bytes answer even when the
rest is refused, so the probe reads one byte at 80 % of the file).
"""

import json
import threading
import time
import urllib.parse

from . import adblock, parse
from .net import NetworkError

WEB_UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 "
          "Safari/537.36")
VISION_UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) "
             "Version/26.0 Safari/605.1.15")
VR_UA = ("com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user "
         "Build/SQ3A.220605.009.A1) gzip")
IOS_UA = "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)"
ANDROID_UA = "com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip"


class Client(object):
    def __init__(self, name, cid, version, ua, context=None, android_sdk=0, muxed_only=False):
        self.name, self.id, self.version, self.ua = name, cid, version, ua
        self.context = context or {}
        self.android_sdk = android_sdk
        self.muxed_only = muxed_only  # its separate streams stop after about 5 MB without a PO token


WEB = Client("WEB", 1, "2.20250923.01.00", WEB_UA)
VISIONOS = Client("VISIONOS", 101, "1.02", VISION_UA,
                  {"deviceMake": "Apple", "deviceModel": "RealityDevice17,1", "osName": "visionOS",
                   "osVersion": "26.5.23O471", "userAgent": VISION_UA})
ANDROID_VR = Client("ANDROID_VR", 28, "1.60.19", VR_UA,
                    {"deviceMake": "Oculus", "deviceModel": "Quest 3", "osName": "Android", "osVersion": "12L",
                     "userAgent": VR_UA}, android_sdk=32)
IOS = Client("IOS", 5, "20.10.4", IOS_UA,
             {"deviceMake": "Apple", "deviceModel": "iPhone16,2", "osName": "iPhone",
              "osVersion": "18.3.2.22D82", "userAgent": IOS_UA}, muxed_only=True)
ANDROID = Client("ANDROID", 3, "20.10.38", ANDROID_UA,
                 {"osName": "Android", "osVersion": "11", "userAgent": ANDROID_UA}, android_sdk=30, muxed_only=True)

PLAYER_CLIENTS = (VISIONOS, ANDROID_VR, IOS, ANDROID)

CHANNEL_TABS = {"videos": "EgZ2aWRlb3PyBgQKAjoA", "shorts": "EgZzaG9ydHPyBgUKA5oBAA==",
                "live": "EgdzdHJlYW1z8gYECgJ6AA=="}
SEARCH_VIDEOS_ONLY = "EgIQAQ=="

CLIENT_REST = 10 * 60
VISITOR_REST = 30 * 60

SB_CATEGORIES = ["sponsor", "selfpromo", "interaction", "intro", "outro", "preview", "filler",
                 "music_offtopic", "poi_highlight"]


class YTError(Exception):
    """kind: network | blocked | age | unavailable | bad"""

    def __init__(self, kind, message):
        Exception.__init__(self, message)
        self.kind = kind
        self.message = message


def expiry_of(url):
    """The number after expire= in a stream address (0 when absent)."""
    try:
        query = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
        return int(query.get("expire", ["0"])[0])
    except (ValueError, TypeError):
        return 0


class InnerTube(object):
    def __init__(self, upstream, hl="es", gl="MX", invidious="", stats=None, log=print,
                 youtube="https://www.youtube.com", suggest="https://clients1.google.com",
                 sponsor="https://sponsor.ajay.app"):
        self.net = upstream
        self.hl, self.gl = hl, gl
        self.invidious = invidious.rstrip("/")
        self.stats = stats or adblock.AdStats()
        self.log = log
        self.youtube, self.suggest_host, self.sponsor = youtube, suggest, sponsor
        self._lock = threading.Lock()
        self._visitor = ""
        self._visitor_rest_until = 0
        self._rest_until = {}
        self._players = {}  # video id -> (expires, result)

    # -- plumbing ------------------------------------------------------------------------------------------------

    def _check(self, reply, what):
        if reply.ok():
            return reply
        kind = "unavailable" if reply.status == 404 else "bad"
        raise YTError(kind, "%s: HTTP %d" % (what, reply.status))

    def _get(self, url, ua=WEB_UA, what="request", headers=None):
        hdrs = {"User-Agent": ua}
        hdrs.update(headers or {})
        try:
            return self._check(self.net.request("GET", url, hdrs), what)
        except NetworkError as err:
            raise YTError("network", "%s: %s" % (what, err))

    def visitor_data(self):
        with self._lock:
            if self._visitor:
                return self._visitor
        try:
            reply = self.net.request("GET", self.youtube + "/sw.js_data",
                                     {"User-Agent": WEB_UA, "Cookie": "SOCS=CAI"})
            visitor = parse.parse_visitor_data(reply.text()) if reply.ok() else ""
        except NetworkError:
            visitor = ""
        if not visitor:
            self.log("youtube: sin visitor id")
            return ""
        with self._lock:
            self._visitor = visitor
        return visitor

    def post(self, client, endpoint, fields, visitor=False):
        client_ctx = {"clientName": client.name, "clientVersion": client.version, "hl": self.hl, "gl": self.gl}
        client_ctx.update(client.context)
        if client.android_sdk:
            client_ctx["androidSdkVersion"] = client.android_sdk
        vis = self.visitor_data() if visitor else ""
        if vis:
            client_ctx["visitorData"] = vis
        body = {"context": {"client": client_ctx}}
        body.update(fields)
        headers = {"Content-Type": "application/json", "User-Agent": client.ua,
                   "X-YouTube-Client-Name": str(client.id), "X-YouTube-Client-Version": client.version,
                   "Origin": "https://www.youtube.com"}
        if vis:
            headers["X-Goog-Visitor-Id"] = vis
        url = "%s/youtubei/v1/%s?prettyPrint=false" % (self.youtube, endpoint)
        try:
            reply = self.net.request("POST", url, headers, json.dumps(body))
        except NetworkError as err:
            raise YTError("network", "%s: %s" % (endpoint, err))
        if reply.status in (401, 403):
            raise YTError("blocked", "%s: HTTP %d" % (endpoint, reply.status))
        self._check(reply, endpoint)
        try:
            doc = parse.loads(reply.text())
        except parse.ParseError:
            raise YTError("bad", endpoint + ": not JSON")
        if endpoint == "player":  # counted before the filter empties them
            doc["_vtVideoAds"] = adblock.count_video_ads(doc)
        removed = adblock.strip_ads(doc)
        if removed:
            self.stats.add(renderers=removed)
        return doc

    # -- pages ---------------------------------------------------------------------------------------------------

    def search(self, query, params=None, cont=None):
        if cont:
            return parse.parse_search(self.post(WEB, "search", {"continuation": cont}))
        fields = {"query": query}
        if params:
            fields["params"] = params
        return parse.parse_search(self.post(WEB, "search", fields))

    def suggestions(self, text):
        url = "%s/complete/search?client=youtube-lr&ds=yt&xhr=t&oe=utf-8&hl=%s&gl=%s&q=%s" % (
            self.suggest_host, urllib.parse.quote(self.hl), urllib.parse.quote(self.gl), urllib.parse.quote(text))
        return parse.parse_suggestions(self._get(url, what="suggestions").text())

    def channel(self, channel_id, tab="videos", cont=None):
        if cont:
            return parse.parse_videos(self.post(WEB, "browse", {"continuation": cont}))
        params = CHANNEL_TABS.get(tab, CHANNEL_TABS["videos"])
        page = parse.parse_channel(self.post(WEB, "browse", {"browseId": channel_id, "params": params}))
        page["channel"]["id"] = channel_id
        return page

    def next(self, video_id):
        return parse.parse_next(self.post(WEB, "next", {"videoId": video_id}))

    def channel_feed(self, channel_id):
        if not channel_id or not all(c.isalnum() or c in "-_" for c in channel_id):
            raise YTError("bad", "feed: not a channel id")
        reply = self._get(self.youtube + "/feeds/videos.xml?channel_id=" + channel_id, what="feed")
        try:
            return parse.parse_rss(reply.text())
        except parse.ParseError as err:
            raise YTError("bad", str(err))

    def segments(self, video_id, categories=None):
        cats = [c for c in (categories or SB_CATEGORIES) if c in SB_CATEGORIES]
        url = "%s/api/skipSegments?videoID=%s&categories=%s&actionTypes=%s" % (
            self.sponsor, urllib.parse.quote(video_id), urllib.parse.quote(json.dumps(cats)),
            urllib.parse.quote(json.dumps(["skip", "poi"])))
        try:
            reply = self.net.request("GET", url, {"User-Agent": WEB_UA})
        except NetworkError as err:
            raise YTError("network", "sponsorblock: %s" % err)
        if reply.status == 404:
            return []  # SponsorBlock's way of saying "none"
        self._check(reply, "sponsorblock")
        try:
            return parse.parse_segments(json.loads(reply.text()))
        except ValueError:
            raise YTError("bad", "sponsorblock: not JSON")

    def segment_viewed(self, uuid):
        url = "%s/api/viewedVideoSponsorTime?UUID=%s" % (self.sponsor, urllib.parse.quote(uuid))
        try:
            self.net.request("POST", url, {"User-Agent": WEB_UA}, b"")
        except NetworkError:
            pass

    def captions(self, url):
        """A caption track as WebVTT (only addresses a player reply gave are asked)."""
        sep = "&" if "?" in url else "?"
        return self._get(url + sep + "fmt=vtt", what="captions").text()

    # -- streams -------------------------------------------------------------------------------------------------

    def reachable(self, url, ua, clen):
        """The first kilobyte of a stream answers; a stream that needs a PO token refuses a range further on."""
        at = clen // 10 * 8 if clen > 0 else 0
        rng = "bytes=%d-%d" % (at, at if clen > 0 else 1023)
        try:
            reply = self.net.request("GET", url, {"User-Agent": ua, "Range": rng}, timeout=15, max_bytes=64 * 1024)
        except NetworkError as err:
            self.log("youtube: sonda en %d: %s" % (at, err))
            return False
        if not reply.ok():
            self.log("youtube: sonda en %d: HTTP %d" % (at, reply.status))
        return reply.ok()

    def _resting(self, client):
        with self._lock:
            return time.time() < self._rest_until.get(client.name, 0)

    def _from_clients(self, video_id, choose, state):
        clients = [c for c in PLAYER_CLIENTS if not self._resting(c)] or [PLAYER_CLIENTS[0]]
        bot_words = ""
        for client in clients:
            try:
                raw = self.post(client, "player", {"videoId": video_id}, visitor=True)
            except YTError as err:
                self.log("youtube: %s player: %s" % (client.name, err.message))
                state["failure"] = err
                state["setback"] = True
                continue
            reply = parse.parse_player(raw)
            ads = raw.get("_vtVideoAds", 0)
            if not reply["playable"]:
                self.log("youtube: %s rechazó: %s" % (client.name, reply["reason"]))
                state["setback"] = True
                bot = reply["botCheck"] or (bot_words and reply["reason"] == bot_words)
                with self._lock:
                    if bot:
                        bot_words = reply["reason"]
                        self._rest_until[client.name] = time.time() + CLIENT_REST
                        state["blocked"] = True
                    else:
                        self._rest_until.pop(client.name, None)
                if not state.get("reason"):
                    state["reason"] = reply["reason"]
                if reply["ageGate"]:  # every client answers the same
                    state["age"] = True
                    state["setback"] = False
                    return None
                continue
            with self._lock:
                self._rest_until.pop(client.name, None)
            chosen = choose(reply, client)
            if chosen is not None:
                chosen["client"] = client.name
                chosen["ua"] = client.ua
                chosen["videoAds"] = ads
                return chosen
            state["setback"] = True
        return None

    def _choose(self, reply, client, max_height, codec):
        if reply["live"]:
            if not reply["hls"]:
                return None
            return {"reply": reply, "mode": "hls", "video": [], "audio": None, "muxed": None, "height": 0}
        muxed = pick_muxed(reply["formats"])
        if client.muxed_only:
            if muxed and self.reachable(muxed["url"], client.ua, muxed["clen"]):
                return {"reply": reply, "mode": "muxed", "video": [], "audio": None, "muxed": muxed,
                        "height": muxed["height"]}
            return None
        ladder, audio = pick_adaptive(reply["formats"], max_height, codec)
        if ladder and audio:
            top = ladder[0]
            if self.reachable(top["url"], client.ua, top["clen"]) and \
                    self.reachable(audio["url"], client.ua, audio["clen"]):
                return {"reply": reply, "mode": "dash", "video": ladder, "audio": audio, "muxed": muxed,
                        "height": top["height"]}
            self.log("youtube: %s: streams rechazados, probando su 360p" % client.name)
        if muxed and self.reachable(muxed["url"], client.ua, muxed["clen"]):
            return {"reply": reply, "mode": "muxed", "video": [], "audio": None, "muxed": muxed,
                    "height": muxed["height"]}
        return None

    def streams(self, video_id, max_height=1080, codec="avc1", fresh=False):
        key = (video_id, max_height, codec)
        now = time.time()
        with self._lock:
            cached = self._players.get(key)
        if cached and not fresh and cached[0] > now + 60:
            return cached[1]
        state = {}
        kept_visitor = bool(self._visitor)

        def choose(reply, client):
            return self._choose(reply, client, max_height, codec)

        chosen = self._from_clients(video_id, choose, state)
        # YouTube stops honouring a visitor id after some hours: only a 360p may still come. A new id helps.
        fell_back = chosen is not None and state.get("setback") and chosen["mode"] == "muxed"
        with self._lock:
            visitor_rested = now >= self._visitor_rest_until
        if kept_visitor and visitor_rested and not state.get("age") and \
                ((chosen is None and state.get("reason")) or fell_back):
            self.log("youtube: probando con un visitor id nuevo")
            with self._lock:
                self._visitor = ""
            again = self._from_clients(video_id, choose, {})
            if again is not None and (chosen is None or again["height"] > chosen["height"] or again["mode"] == "dash"):
                chosen = again
            else:
                with self._lock:
                    self._visitor_rest_until = now + VISITOR_REST
        if chosen is None and self.invidious:
            chosen = self._from_invidious(video_id)
        if chosen is None:
            if state.get("age"):
                raise YTError("age", state.get("reason") or "Video con restricción de edad")
            if state.get("reason"):
                raise YTError("blocked" if state.get("blocked") else "unavailable", state["reason"])
            if state.get("failure"):
                raise state["failure"]
            raise YTError("unavailable", "No hay un stream reproducible")
        if chosen.get("videoAds"):
            self.stats.add(video_ads=chosen["videoAds"])
        urls = [f["url"] for f in chosen["video"]] + [f["url"] for f in (chosen["audio"], chosen["muxed"]) if f]
        expiries = [expiry_of(u) for u in urls if expiry_of(u) > 0]
        expires = min(expiries) if expiries else now + 5 * 3600
        with self._lock:
            self._players[key] = (expires, chosen)
            if len(self._players) > 64:  # forget the oldest
                for old in sorted(self._players, key=lambda k: self._players[k][0])[:16]:
                    self._players.pop(old, None)
        return chosen

    def _from_invidious(self, video_id):
        """Playtube's last resort: an Invidious instance, which proxies the video itself (local=true)."""
        try:
            reply = self._get("%s/api/v1/videos/%s?local=true" % (self.invidious, urllib.parse.quote(video_id)),
                              what="invidious")
            doc = json.loads(reply.text())
        except (YTError, ValueError) as err:
            self.log("youtube: Invidious: %s" % err)
            return None
        muxed = None
        for entry in doc.get("formatStreams") or []:
            url = entry.get("url") or ""
            if url.startswith("/"):
                url = self.invidious + url
            if url:
                muxed = {"itag": parse._int(entry.get("itag")), "url": url, "height": 360, "clen": 0,
                         "mime": "video/mp4", "codecs": "avc1.42001E, mp4a.40.2", "muxed": True}
        reply = {"title": doc.get("title") or "", "description": doc.get("description") or "",
                 "channel": doc.get("author") or "", "channelId": doc.get("authorId") or "",
                 "duration": parse._int(doc.get("lengthSeconds")), "live": bool(doc.get("liveNow")),
                 "hls": doc.get("hlsUrl") or "", "captions": [], "formats": []}
        return {"reply": reply, "mode": "invidious", "video": [], "audio": None, "muxed": muxed, "height": 360,
                "client": "Invidious", "ua": WEB_UA, "videoAds": 0,
                "dash": "%s/api/manifest/dash/id/%s?local=true" % (self.invidious, video_id)}

    def stream_format(self, video_id, itag):
        """A format the bridge itself was given (the only addresses /vp/ will fetch)."""
        now = time.time()
        with self._lock:
            entries = [v for k, v in self._players.items() if k[0] == video_id and v[0] > now]
        for _, chosen in entries:
            for fmt in list(chosen["video"]) + [chosen["audio"], chosen["muxed"]]:
                if fmt and fmt.get("itag") == itag:
                    return fmt, chosen["ua"]
        return None, None

    def forget(self, video_id):
        with self._lock:
            for key in [k for k in self._players if k[0] == video_id]:
                self._players.pop(key, None)


# -------------------------------------------------------------------------------------------------------------------
# Format choice


def _is_h264(fmt):
    return fmt["container"] == "mp4" and fmt["codecs"].startswith("avc1")


def _is_vp9(fmt):
    # vp09.02 is the 10-bit HDR profile: left out, the TV's SDR picture is wanted
    return fmt["container"] == "webm" and (fmt["codecs"] == "vp9" or fmt["codecs"].startswith("vp09.00"))


def pick_muxed(formats):
    """The file with sound (itag 18, 360p H.264 + AAC)."""
    for fmt in formats:
        if fmt["muxed"] and _is_h264(fmt) and "mp4a" in fmt["codecs"]:
            return fmt
    return None


def pick_adaptive(formats, max_height, codec="avc1", prefer_60=False):
    """A ladder of video sizes (highest first, at most max_height, one per height) and one audio stream."""
    def family(test):
        out = [f for f in formats if not f["muxed"] and f["kind"] == "video" and f["height"] > 0 and test(f)
               and f["init"] and f["index"]]
        return out

    order = [_is_vp9, _is_h264] if codec == "vp9" else [_is_h264, _is_vp9]
    videos = []
    for test in order:
        videos = family(test)
        if videos:
            break
    by_height = {}
    for fmt in videos:
        h = fmt["height"]
        current = by_height.get(h)
        sixty = fmt["fps"] > 30
        if current is None:
            by_height[h] = fmt
        else:
            current_sixty = current["fps"] > 30
            if sixty != current_sixty:
                if sixty == prefer_60:
                    by_height[h] = fmt
            elif fmt["bitrate"] > current["bitrate"]:
                by_height[h] = fmt
    heights = sorted(by_height, reverse=True)
    fitting = [h for h in heights if h <= max_height]
    if not fitting and heights:
        fitting = [heights[-1]]
    ladder = [by_height[h] for h in fitting]

    audios = [f for f in formats if not f["muxed"] and f["kind"] == "audio" and not f["drc"]
              and f["init"] and f["index"]]
    audio = None
    for test in (lambda f: f["itag"] == 140,
                 lambda f: f["container"] == "mp4" and f["codecs"].startswith("mp4a"),
                 lambda f: f["container"] == "webm" and f["codecs"] == "opus"):
        candidates = [f for f in audios if test(f)]
        if candidates:
            defaults = [f for f in candidates if f["audioDefault"]]
            audio = max(defaults or candidates, key=lambda f: f["bitrate"])
            break
    return ladder, audio
