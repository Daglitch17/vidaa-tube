"""yt-dlp as the second way to a video's streams, when YouTube asks the bridge's own clients to "sign in to confirm
you're not a bot" (or only gives them the 360p file).

yt-dlp keeps up with YouTube's changes (its signature and "n" challenges are solved with a JavaScript runtime such
as Deno) and can use your browser's cookies, which YouTube trusts far more than a bare client. It is optional:
the bridge uses it only if it is installed (on the Raspberry: ~/vidaatube-env/bin/pip install -U "yt-dlp[default]" deno).

Its formats become the same "chosen" streams the bridge's own clients give: DASH (separate H.264 video sizes and
an AAC audio, their index ranges read from the first bytes of each file), the 360p file, or HLS.
"""

import re
import os
import shutil
import sys
import struct
import urllib.parse

from .innertube import YTError
from .net import NetworkError

try:  # optional
    import yt_dlp
    from yt_dlp.utils import DownloadError
except ImportError:  # pragma: no cover - depends on what is installed
    yt_dlp = None
    DownloadError = Exception

try:  # yt-dlp's JavaScript solver, packaged on its own (yt-dlp-ejs); else fetched from GitHub when needed
    import yt_dlp_ejs  # noqa: F401
    HAS_EJS = True
except ImportError:
    HAS_EJS = False

RUNTIMES = (("deno", "deno"), ("node", "node"), ("bun", "bun"), ("quickjs", "qjs"))
MAX_RUNGS = 5          # video sizes in the ladder (each one costs a small request for its index)
PROBE_BYTES = 16384


def mp4_ranges(data):
    """(init, index) byte ranges of an on-demand MP4 from its first bytes: [ftyp moov] and [sidx]; None if not
    found in them. Also says how many bytes would be needed to see the sidx box."""
    offset, init = 0, None
    while offset + 8 <= len(data):
        size, kind = struct.unpack(">I4s", data[offset:offset + 8])
        if size == 1 and offset + 16 <= len(data):
            size = struct.unpack(">Q", data[offset + 8:offset + 16])[0]
        if size < 8:
            return None, None, 0
        if kind == b"moov":
            init = (0, offset + size - 1)
        elif kind == b"sidx":
            return init, (offset, offset + size - 1), 0
        elif kind in (b"moof", b"mdat"):
            return None, None, 0
        offset += size
    return None, None, offset + 8


def available():
    return yt_dlp is not None


def version():
    if yt_dlp is None:
        return ""
    try:
        return yt_dlp.version.__version__
    except AttributeError:  # pragma: no cover
        return "?"


def runtimes():
    """The JavaScript runtimes yt-dlp can use. Also looks beside this Python: "pip install deno" in a virtual
    environment (the Raspberry Pi guide) leaves deno there, outside the PATH."""
    found = {}
    here = os.path.dirname(sys.executable or "")
    for key, exe in RUNTIMES:
        path = shutil.which(exe, path=here) if here else None
        path = path or shutil.which(exe)
        if path:
            found[key] = {"path": path}
    return found


class YtDlp(object):
    def __init__(self, upstream, cookies_file="", cookies_browser="", log=print):
        self.net = upstream
        self.cookies_file = cookies_file or ""
        self.cookies_browser = cookies_browser or ""
        self.log = log
        self.js = runtimes()

    def describe(self):
        if not available():
            return {"available": False}
        return {"available": True, "version": version(), "js": sorted(self.js) or [],
                "cookies": "navegador " + self.cookies_browser if self.cookies_browser
                else ("archivo" if self.cookies_file else "")}

    # -- asking yt-dlp -------------------------------------------------------------------------------------------

    def _options(self):
        opts = {"quiet": True, "no_warnings": True, "skip_download": True, "noplaylist": True,
                "socket_timeout": 20, "logger": _Quiet(self.log)}
        if self.js:
            opts["js_runtimes"] = self.js
        if not HAS_EJS:
            opts["remote_components"] = ["ejs:github"]
        if self.cookies_file:
            opts["cookiefile"] = self.cookies_file
        if self.cookies_browser:
            opts["cookiesfrombrowser"] = (self.cookies_browser,)
        return opts

    def info(self, video_id):
        if not available():
            raise YTError("unavailable", "yt-dlp no está instalado")
        try:
            with yt_dlp.YoutubeDL(self._options()) as ydl:
                return ydl.extract_info("https://www.youtube.com/watch?v=" + video_id, download=False)
        except DownloadError as err:
            text = re.sub(r"^ERROR:\s*(\[youtube\]\s*[\w-]+:\s*)?", "", str(err)).strip()
            low = text.lower()
            if "not a bot" in low or "no eres un bot" in low:
                raise YTError("blocked", text.split(". Use --cookies")[0])
            if re.search(r"confirm your age|age[- ]restrict|inappropriate for some", low):
                raise YTError("age", text)
            if re.search(r"unable to (download|connect)|timed out|connection|proxy|name resolution", low):
                raise YTError("network", "yt-dlp: " + text[:200])
            if "private" in low or "unavailable" in low or "removed" in low:
                raise YTError("unavailable", text)
            raise YTError("bad", "yt-dlp: " + text[:300])
        except Exception as err:  # yt-dlp's own failures must not take the bridge down
            raise YTError("bad", "yt-dlp: %s" % err)

    def streams(self, video_id, max_height=1080):
        info = self.info(video_id)
        return self.from_info(info, max_height)

    # -- its formats as the bridge's streams ---------------------------------------------------------------------

    def _ranges(self, fmt):
        headers = dict(fmt["headers"])
        need = PROBE_BYTES
        for _ in range(3):
            headers["Range"] = "bytes=0-%d" % (need - 1)
            try:
                reply = self.net.request("GET", fmt["url"], headers, timeout=15, max_bytes=need + 1024)
            except NetworkError:
                return False
            if reply.status not in (200, 206):
                return False
            init, index, more = mp4_ranges(reply.body[:need])
            if init and index:
                fmt["init"], fmt["index"] = init, index
                return True
            if not more or more > 4 * 1024 * 1024:
                return False
            need = more + 1024
        return False

    def from_info(self, info, max_height=1080):
        formats = [f for f in (info.get("formats") or []) if f.get("url")]
        duration = int(info.get("duration") or 0)
        captions = _captions(info)
        reply = {"playable": True, "reason": "", "botCheck": False, "ageGate": False,
                 "title": info.get("title") or "", "description": (info.get("description") or "")[:5000],
                 "channel": info.get("channel") or info.get("uploader") or "",
                 "channelId": info.get("channel_id") or "", "duration": duration,
                 "live": bool(info.get("is_live")), "hls": "", "captions": captions, "formats": []}
        reply["storyboard"] = _storyboard(info, duration)
        base = {"reply": reply, "video": [], "audio": None, "muxed": None, "height": 0, "client": "yt-dlp",
                "videoAds": 0}

        hls = [f for f in formats if str(f.get("protocol", "")).startswith("m3u8") and f.get("manifest_url")]
        if reply["live"]:
            if not hls:
                raise YTError("unavailable", "yt-dlp no dio la transmisión en vivo")
            top = max(hls, key=lambda f: (f.get("height") or 0, f.get("tbr") or 0))
            reply["hls"] = top["manifest_url"]
            return dict(base, mode="hls", ua=_headers(top).get("User-Agent", ""))

        plain = [f for f in formats if f.get("protocol") in ("https", "http")]
        videos = [f for f in plain if _codec(f.get("vcodec")).startswith("avc1") and _codec(f.get("acodec")) == ""
                  and f.get("ext") == "mp4" and f.get("height")]
        by_height = {}
        for f in videos:
            cur = by_height.get(f["height"])
            key = ((f.get("fps") or 0) <= 30, f.get("tbr") or 0)
            if cur is None or key > ((cur.get("fps") or 0) <= 30, cur.get("tbr") or 0):
                by_height[f["height"]] = f
        heights = sorted(by_height, reverse=True)
        fitting = [h for h in heights if h <= max_height] or heights[-1:]
        audios = [f for f in plain if _codec(f.get("vcodec")) == "" and _codec(f.get("acodec")).startswith("mp4a")
                  and f.get("ext") == "m4a" and "drc" not in str(f.get("format_id"))]
        audios.sort(key=lambda f: (f.get("language_preference") or 0, str(f.get("format_id")).startswith("140"),
                                   f.get("abr") or 0), reverse=True)
        muxed = next((f for f in plain if str(f.get("format_id")) == "18"), None)

        ladder = []
        for h in fitting[:MAX_RUNGS]:
            fmt = _format(by_height[h], "video", duration)
            if self._ranges(fmt):
                ladder.append(fmt)
        audio = None
        for f in audios[:3]:
            fmt = _format(f, "audio", duration)
            if self._ranges(fmt):
                audio = fmt
                break
        muxed_fmt = _format(muxed, "muxed", duration) if muxed else None
        if ladder and audio:
            return dict(base, mode="dash", video=ladder, audio=audio, muxed=muxed_fmt, height=ladder[0]["height"],
                        ua=audio["headers"].get("User-Agent", ""))
        if muxed_fmt:
            return dict(base, mode="muxed", muxed=muxed_fmt, height=muxed_fmt["height"] or 360,
                        ua=muxed_fmt["headers"].get("User-Agent", ""))
        if hls:
            top = max(hls, key=lambda f: (f.get("height") or 0) if (f.get("height") or 0) <= max_height else -1)
            reply["hls"] = top["manifest_url"]
            return dict(base, mode="hls", ua=_headers(top).get("User-Agent", ""))
        raise YTError("unavailable", "yt-dlp no encontró un formato que la TV pueda reproducir")


class _Quiet(object):
    """yt-dlp's messages: errors and warnings to the bridge's log, the rest dropped."""

    def __init__(self, log):
        self.log = log

    def debug(self, msg):
        pass

    def info(self, msg):
        pass

    def warning(self, msg):
        if "JavaScript runtime" in msg or "n challenge" in msg or "Signature" in msg:
            self.log("yt-dlp: " + msg[:200])

    def error(self, msg):
        pass


def _codec(value):
    value = str(value or "")
    return "" if value in ("none", "None") else value


def _headers(f):
    kept = {}
    for name, value in (f.get("http_headers") or {}).items():
        if name.lower() in ("user-agent", "origin", "referer", "accept-language"):
            kept[name.title()] = value
    return kept


def _clen(f):
    if f.get("filesize"):
        return int(f["filesize"])
    q = urllib.parse.parse_qs(urllib.parse.urlparse(f.get("url") or "").query)
    try:
        return int(q.get("clen", ["0"])[0])
    except ValueError:
        return 0


def _format(f, kind, duration):
    m = re.match(r"\d+", str(f.get("format_id") or "0"))
    vcodec, acodec = _codec(f.get("vcodec")), _codec(f.get("acodec"))
    codecs = vcodec if kind == "video" else (acodec if kind == "audio" else ", ".join(c for c in (vcodec, acodec) if c))
    return {
        "itag": int(m.group()) if m else 0,
        "url": f["url"],
        "mime": "audio/mp4" if kind == "audio" else "video/mp4",
        "kind": "audio" if kind == "audio" else "video",
        "container": "mp4",
        "codecs": codecs,
        "muxed": kind == "muxed",
        "width": int(f.get("width") or 0),
        "height": int(f.get("height") or 0),
        "fps": int(f.get("fps") or 0),
        "bitrate": int((f.get("tbr") or f.get("vbr") or f.get("abr") or 0) * 1000),
        "clen": _clen(f),
        "approxMs": duration * 1000,
        "init": None,
        "index": None,
        "sampleRate": int(f.get("asr") or 0),
        "channels": int(f.get("audio_channels") or 2),
        "drc": False,
        "audioDefault": True,
        "audioTrackId": "",
        "audioTrackName": "",
        "quality": f.get("format_note") or "",
        "headers": _headers(f),
        "ua": _headers(f).get("User-Agent", ""),
    }


def _storyboard(info, duration):
    """yt-dlp's storyboard formats (sb0, sb1, ...) as the bridge's seek previews: the largest at most 320 wide."""
    best = None
    for f in info.get("formats") or []:
        if f.get("protocol") != "mhtml" or not f.get("fragments"):
            continue
        w, h, cols, rows = (int(f.get(k) or 0) for k in ("width", "height", "columns", "rows"))
        if min(w, h, cols, rows) <= 0 or w > 320:
            continue
        if best is None or w > best[0]:
            best = (w, h, cols, rows, [x["url"] for x in f["fragments"] if x.get("url")][:200])
    if best is None or not best[4] or duration <= 0:
        return None
    w, h, cols, rows, sheets = best
    count = len(sheets) * cols * rows
    return {"width": w, "height": h, "count": count, "cols": cols, "rows": rows,
            "interval": max(1, duration * 1000 // count), "sheets": sheets}


def _captions(info):
    """Its subtitles as the bridge's caption tracks: every written one; automatic ones only in the video's own
    language, Spanish and English (YouTube offers a hundred machine translations)."""
    out = []
    lang0 = (info.get("language") or "").split("-")[0]

    def vtt(entries):
        for e in entries or []:
            if e.get("ext") == "vtt" and e.get("url"):
                return e
        return None

    for lang, entries in sorted((info.get("subtitles") or {}).items()):
        e = vtt(entries)
        if e and lang != "live_chat":
            out.append({"lang": lang, "name": e.get("name") or lang, "auto": False, "url": e["url"]})
    wanted = [l for l in (lang0, "es", "en") if l]
    autos = info.get("automatic_captions") or {}
    for lang in wanted:
        key = lang + "-orig" if lang + "-orig" in autos else lang
        e = vtt(autos.get(key))
        if e and not any(c["lang"] == lang for c in out):
            out.append({"lang": lang, "name": (e.get("name") or lang), "auto": True, "url": e["url"]})
    return out[:20]
