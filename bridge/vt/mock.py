"""Demo mode: a pretend YouTube, SponsorBlock and googlevideo, with short test videos made by ffmpeg.

It answers with replies of the same shape as the real services (renderer names, ad slots, bot-check refusals,
SponsorBlock segments) so the whole bridge runs as it would, without a network: useful to try the TV app's
remote navigation and the player before YouTube is involved, and for the automated tests.
"""

import io
import json
import os
import shutil
import struct
import subprocess
import threading
import time
import urllib.parse

from .net import Response

DURATION = 90  # seconds of every test video

CHANNELS = [
    ("UCmockChannel00000000001", "Canal Demo Ciencia", "@demociencia"),
    ("UCmockChannel00000000002", "Canal Demo Música", "@demomusica"),
    ("UCmockChannel00000000003", "Canal Demo Juegos", "@demojuegos"),
]
TITLES = ["Cómo funciona un motor eléctrico", "Robótica en 10 minutos", "El mejor solo de batería",
          "Bajo: 5 líneas fáciles", "Telecomunicaciones explicadas", "Speedrun en vivo", "Cálculo III: Stokes",
          "Puebla desde un dron", "Antenas caseras que funcionan", "Reseña: proyector barato",
          "Música para programar", "Arduino vs ESP32", "Noticias de tecnología", "Villahermosa en 4K",
          "Cocina rápida: tacos", "Documental: el espacio"]

# Videos that behave differently (11 characters, like YouTube's)
AGE_GATED = "mockAgeGate"
MUXED_ONLY = "mockMuxOnly"
LIVE = "mockLiveVid"
LIVE_WINDOW = 6          # segments in the live playlist
ACCOUNT_NAME = "Cuenta Demo"
PLAYLISTS = [("PLmockList0001", "Mi lista de robótica", 8), ("PLmockList0002", "Bajo y batería", 6),
             ("PLmockList0003", "Para estudiar", 10)]
WEB_ONLY_PLAYLIST = "PLmockWebOnly"


def video_id(n):
    return "mockVid%04d" % n


def _ranges(path):
    """(init, index) byte ranges of an on-demand fragmented MP4: [ftyp moov] and [sidx]."""
    with open(path, "rb") as fh:
        data = fh.read(1 << 20)
    offset, init, index = 0, None, None
    while offset + 8 <= len(data):
        size, kind = struct.unpack(">I4s", data[offset:offset + 8])
        if size == 1:
            size = struct.unpack(">Q", data[offset + 8:offset + 16])[0]
        if size < 8:
            break
        if kind == b"moov":
            init = (0, offset + size - 1)
        elif kind == b"sidx":
            index = (offset, offset + size - 1)
            break
        offset += size
    return init, index


class Media(object):
    """The test files, made once with ffmpeg and kept in a folder."""

    SPECS = {
        # itag: (file, kind, width, height, args)
        134: ("v360.mp4", "video", 640, 360),
        136: ("v720.mp4", "video", 1280, 720),
        140: ("a140.m4a", "audio", 0, 0),
        18: ("m18.mp4", "muxed", 640, 360),
    }

    def __init__(self, folder):
        self.folder = folder
        self.live = []
        self.ready = False
        self.error = ""
        self.info = {}
        self._lock = threading.Lock()

    def ensure(self):
        with self._lock:
            if self.ready or self.error:
                return self.ready
            try:
                self._make()
                self.ready = True
            except Exception as err:  # no ffmpeg: the app still runs, the videos do not play
                self.error = str(err)
            return self.ready

    def _make(self):
        os.makedirs(self.folder, exist_ok=True)
        ffmpeg = shutil.which("ffmpeg")
        frag = ["-movflags", "+frag_keyframe+empty_moov+default_base_moof+global_sidx", "-f", "mp4"]
        src = ["-f", "lavfi", "-i", "testsrc=s=%dx%d:r=24:d=" + str(DURATION)]
        tone = ["-f", "lavfi", "-i", "sine=f=330:beep_factor=4:d=" + str(DURATION)]
        x264 = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "36", "-g", "48", "-keyint_min", "48",
                "-sc_threshold", "0", "-pix_fmt", "yuv420p"]
        jobs = {
            "v360.mp4": [src[0], src[1], src[2], src[3] % (640, 360)] + x264 + ["-profile:v", "main"] + frag,
            "v720.mp4": [src[0], src[1], src[2], src[3] % (1280, 720)] + x264 + ["-profile:v", "high"] + frag,
            "a140.m4a": tone + ["-c:a", "aac", "-b:a", "128k", "-ac", "2", "-ar", "44100",
                                "-frag_duration", "2000000"] + frag,
            "m18.mp4": [src[0], src[1], src[2], src[3] % (640, 360)] + tone + x264 +
                       ["-profile:v", "baseline", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart",
                        "-f", "mp4"],
        }
        for name, args in jobs.items():
            path = os.path.join(self.folder, name)
            if not os.path.exists(path) or os.path.getsize(path) == 0:
                if not ffmpeg:
                    raise RuntimeError("ffmpeg no está instalado")
                subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-y"] + args + [path + ".tmp"],
                               check=True)
                os.replace(path + ".tmp", path)
        sheets = os.path.join(self.folder, "sb")
        if not os.path.exists(os.path.join(sheets, "M1.jpg")):
            # the seek previews: a picture every 2 s, 160x90, in sheets of 5x5 (as YouTube's storyboards)
            os.makedirs(sheets, exist_ok=True)
            subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-i",
                            os.path.join(self.folder, "v360.mp4"), "-vf", "fps=1/2,scale=160:90,tile=5x5",
                            "-start_number", "0", "-q:v", "5", os.path.join(sheets, "M%d.jpg")], check=True)
        live = os.path.join(self.folder, "live", "index.m3u8")
        if not os.path.exists(live):
            os.makedirs(os.path.dirname(live), exist_ok=True)
            subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-i",
                            os.path.join(self.folder, "m18.mp4"), "-c", "copy", "-f", "hls", "-hls_time", "4",
                            "-hls_list_size", "0", "-hls_segment_filename",
                            os.path.join(os.path.dirname(live), "s%03d.ts"), live + ".tmp.m3u8"], check=True)
            os.replace(live + ".tmp.m3u8", live)
        self.live = []
        with open(live, encoding="utf-8") as fh:
            duration = None
            for line in fh:
                line = line.strip()
                if line.startswith("#EXTINF:"):
                    duration = float(line[8:].split(",")[0])
                elif line and not line.startswith("#") and duration:
                    self.live.append((os.path.join(os.path.dirname(live), line), duration))
                    duration = None
        for itag, spec in self.SPECS.items():
            path = os.path.join(self.folder, spec[0])
            init, index = _ranges(path) if spec[1] != "muxed" else (None, None)
            self.info[itag] = {"path": path, "size": os.path.getsize(path), "init": init, "index": index,
                               "kind": spec[1], "width": spec[2], "height": spec[3]}

    def path(self, itag):
        entry = self.info.get(itag)
        return entry["path"] if entry else None


def _text(s):
    return {"runs": [{"text": s}]}


def _simple(s):
    return {"simpleText": s}


def _video_renderer(n, channel):
    vid = video_id(n)
    minutes = 1 + n % 3
    return {"videoRenderer": {
        "videoId": vid,
        "thumbnail": {"thumbnails": [{"url": "https://i.ytimg.com/vi/%s/hqdefault.jpg" % vid, "width": 480}]},
        "title": _text(TITLES[n % len(TITLES)] + " #%d" % n),
        "ownerText": {"runs": [{"text": channel[1], "navigationEndpoint": {"browseEndpoint": {"browseId": channel[0]}}}]},
        "lengthText": _simple("%d:%02d" % (minutes, (n * 7) % 60) if n % 11 else "1:30"),
        "viewCountText": _simple("%d mil vistas" % (10 + n * 3)),
        "publishedTimeText": _simple("hace %d días" % (1 + n % 9)),
        "trackingParams": "x",
    }}


def _lockup(n, channel, with_channel=True):
    vid = video_id(n)
    rows = []
    if with_channel:
        rows.append({"metadataParts": [{"text": {"content": channel[1], "commandRuns": [{"onTap": {
            "innertubeCommand": {"browseEndpoint": {"browseId": channel[0]}}}}]}}]})
    rows.append({"metadataParts": [{"text": {"content": "%d mil vistas" % (5 + n)}},
                                   {"text": {"content": "hace %d semanas" % (1 + n % 5)}}]})
    return {"lockupViewModel": {
        "contentType": "LOCKUP_CONTENT_TYPE_VIDEO", "contentId": vid,
        "contentImage": {"thumbnailViewModel": {"overlays": [{"thumbnailOverlayBadgeViewModel": {
            "thumbnailBadges": [{"thumbnailBadgeViewModel": {"text": "1:30", "badgeStyle": "THUMBNAIL_OVERLAY_BADGE_STYLE_DEFAULT"}}]}}]}},
        "metadata": {"lockupMetadataViewModel": {"title": {"content": TITLES[n % len(TITLES)] + " #%d" % n},
                                                 "metadata": {"contentMetadataViewModel": {"metadataRows": rows}}}},
    }}


AD_ITEMS = [
    {"adSlotRenderer": {"fulfillmentContent": {"fulfilledLayout": {"inFeedAdLayoutRenderer": {}}}}},
    {"searchPyvRenderer": {"ads": [{"adBadge": "Patrocinado"}]}},
]


def _tile(n, channel, watched=None, live=False):
    vid = LIVE if live else video_id(n)
    overlays = [{"thumbnailOverlayTimeStatusRenderer": {"text": _simple("EN VIVO" if live else "1:30"),
                                                        "style": "LIVE" if live else "DEFAULT"}}]
    if watched:
        overlays.append({"thumbnailOverlayResumePlaybackRenderer": {"percentDurationWatched": watched}})
    return {"tileRenderer": {
        "contentType": "TILE_CONTENT_TYPE_VIDEO", "contentId": vid,
        "onSelectCommand": {"watchEndpoint": {"videoId": vid}},
        "header": {"tileHeaderRenderer": {"thumbnail": {"thumbnails": [
            {"url": "https://i.ytimg.com/vi/%s/hqdefault.jpg" % vid, "width": 480}]}, "thumbnailOverlays": overlays}},
        "metadata": {"tileMetadataRenderer": {
            "title": _simple("Transmisión de prueba en vivo" if live else TITLES[n % len(TITLES)] + " #%d" % n),
            "lines": [{"lineRenderer": {"items": [{"lineItemRenderer": {"text": _text(channel[1])}}]}},
                      {"lineRenderer": {"items": [{"lineItemRenderer": {"text": _simple("%d mil vistas" % (3 + n))}},
                                                  {"lineItemRenderer": {"text": _simple(" \u2022 ")}},
                                                  {"lineItemRenderer": {"text": _simple("hace %d días" % (1 + n % 6))}}]}}]}},
    }}


def _playlist_tile(pid, title, count):
    first = video_id(800 + sum(ord(c) for c in pid) % 50)
    return {"tileRenderer": {
        "contentType": "TILE_CONTENT_TYPE_PLAYLIST", "contentId": pid,
        "onSelectCommand": {"browseEndpoint": {"browseId": "VL" + pid}},
        "header": {"tileHeaderRenderer": {"thumbnail": {"thumbnails": [
            {"url": "https://i.ytimg.com/vi/%s/hqdefault.jpg" % first, "width": 480}]},
            "thumbnailOverlays": [{"thumbnailOverlayTimeStatusRenderer": {"text": _simple("%d videos" % count)}}]}},
        "metadata": {"tileMetadataRenderer": {"title": _simple(title), "lines": [
            {"lineRenderer": {"items": [{"lineItemRenderer": {"text": _text(ACCOUNT_NAME)}}]}}]}},
    }}


def _playlist_lockup(pid, title, count, channel):
    first = video_id(800 + sum(ord(c) for c in pid) % 50)
    return {"lockupViewModel": {
        "contentType": "LOCKUP_CONTENT_TYPE_PLAYLIST", "contentId": pid,
        "contentImage": {"collectionThumbnailViewModel": {"primaryThumbnail": {"thumbnailViewModel": {
            "image": {"sources": [{"url": "https://i.ytimg.com/vi/%s/hqdefault.jpg" % first, "width": 480}]},
            "overlays": [{"thumbnailOverlayBadgeViewModel": {"thumbnailBadges": [
                {"thumbnailBadgeViewModel": {"text": "%d videos" % count}}]}}]}}}},
        "metadata": {"lockupMetadataViewModel": {"title": {"content": title},
                                                 "metadata": {"contentMetadataViewModel": {"metadataRows": [
                                                     {"metadataParts": [{"text": {"content": channel[1]}}]}]}}}},
    }}


def _tv_page(sections, cont=None):
    section = {"contents": sections}
    if cont:
        section["continuations"] = [{"nextContinuationData": {"continuation": cont}}]
    return {"contents": {"tvBrowseRenderer": {"content": {"tvSurfaceContentRenderer": {"content": {
        "sectionListRenderer": section}}}}}}


def _shelf(title, tiles):
    return {"shelfRenderer": {"headerRenderer": {"shelfHeaderRenderer": {"title": _simple(title)}},
                              "content": {"horizontalListRenderer": {"items": tiles}}}}


def _grid(tiles):
    return {"gridRenderer": {"items": tiles}}


class MockUpstream(object):
    def __init__(self, media_folder, latency=0.0):
        self.media = Media(media_folder)
        self.latency = latency
        self.calls = []
        self.started = time.time()
        # the account side of the pretend YouTube
        self.polls = 0
        self.issued = 0
        self.refuse_once = False          # the next authorised call answers 401 (an expired token)
        self.ratings = {}
        self.subscribed = {CHANNELS[0][0], CHANNELS[2][0]}
        self.reports = []                 # (path, query, authorization) of each watch report
        self.bot_all = False              # every client meets the bot check (as YouTube does to a flagged IP)
        self._local = threading.local()   # the headers of the request each thread is answering
        threading.Thread(target=self.media.ensure, daemon=True).start()

    # -- the interface of net.Upstream -------------------------------------------------------------------------

    def request(self, method, url, headers=None, body=None, timeout=None, max_bytes=None):
        if self.latency:
            time.sleep(self.latency)
        parts = urllib.parse.urlparse(url)
        query = urllib.parse.parse_qs(parts.query)
        self.calls.append((method, parts.netloc + parts.path))
        self._local.headers = dict(headers or {})
        if parts.netloc == "manifest.googlevideo.com":
            return self._hls(parts.path)
        if "googlevideo.com" in parts.netloc:
            status, hdrs, stream = self.open_stream(url, headers)
            return Response(status, hdrs, stream.read())
        if parts.path == "/sw.js_data":
            doc = [[None, None, [[[None] * 13 + ["CgtNT0NLVklTSVRPUg%3D%3D"]]]]]
            return self._ok(")]}'" + json.dumps(doc), "application/json")
        if parts.path.startswith("/o/oauth2/"):
            return self._oauth(parts.path, json.loads(body.decode("utf-8") if isinstance(body, bytes) else body))
        if parts.path == "/revoke":
            return self._ok("{}", "application/json")
        if parts.path.startswith("/api/stats/"):
            if not self._authorised():
                return Response(401, {}, b"")
            self.reports.append((parts.path, query, self._local.headers.get("Authorization")))
            return Response(204, {}, b"")
        if parts.path == "/votes":
            vid = query.get("videoId", [""])[0]
            n = int(vid[-4:]) if vid[-4:].isdigit() else 7
            return self._ok(json.dumps({"id": vid, "likes": 1200 + n * 37, "dislikes": 40 + n * 3, "rating": 4.8,
                                        "viewCount": 12345, "deleted": False}), "application/json")
        if parts.path == "/api/branding":
            vid = query.get("videoID", [""])[0]
            n = int(vid[-4:]) if vid[-4:].isdigit() else 1
            doc = {"titles": [], "thumbnails": [], "randomTime": 0.3, "videoDuration": DURATION}
            if n % 3 == 0:
                doc["titles"] = [{"title": "Lo que de verdad pasa en el video #%d" % n, "original": False,
                                  "votes": 2, "locked": False, "UUID": "t%d" % n}]
                doc["thumbnails"] = [{"timestamp": 42.5, "original": False, "votes": 1, "locked": False}]
            return self._ok(json.dumps(doc), "application/json")
        if parts.path.startswith("/youtubei/v1/"):
            payload = json.loads(body.decode("utf-8") if isinstance(body, bytes) else body)
            endpoint = parts.path[len("/youtubei/v1/"):]
            client = payload.get("context", {}).get("client", {}).get("clientName", "")
            if self._local.headers.get("Authorization") and not self._authorised():
                return Response(401, {"content-type": "application/json"}, b'{"error":{"code":401}}')
            if client == "TVHTML5" and endpoint in ("browse",) and not self._local.headers.get("Authorization"):
                bid = payload.get("browseId") or payload.get("continuation") or ""
                if bid.startswith("FE") or bid == "VLWL" or bid.startswith("mock-tv-FE"):
                    return Response(400, {"content-type": "application/json"}, b'{"error":{"code":400}}')
            reply = getattr(self, "_" + endpoint.replace("/", "_"))(payload)
            if isinstance(reply, Response):
                return reply
            return self._ok(json.dumps(reply), "application/json")
        if parts.path == "/complete/search":
            q = query.get("q", [""])[0]
            doc = [q, [[q + suffix, 0, [512]] for suffix in (" música", " en vivo", " tutorial", " 2026", " reseña")],
                   {"k": 1}]
            return self._ok(json.dumps(doc), "application/json")
        if parts.path == "/feeds/videos.xml":
            return self._ok(self._rss(query.get("channel_id", [""])[0]), "application/atom+xml")
        if parts.path == "/api/skipSegments":
            vid = query.get("videoID", [""])[0]
            if not vid.startswith("mock"):
                return Response(404, {}, b"Not Found")
            return self._ok(json.dumps(self._segments(vid)), "application/json")
        if parts.path == "/api/viewedVideoSponsorTime":
            return self._ok("", "text/plain")
        if parts.path == "/api/timedtext":
            vtt = "WEBVTT\n\n00:00:01.000 --> 00:00:06.000\nSubtítulo de prueba\n\n" \
                  "00:00:15.000 --> 00:00:20.000\nVidaaTube en modo demo\n"
            return self._ok(vtt, "text/vtt")
        return Response(404, {}, b"mock: unknown " + url.encode())

    def open_stream(self, url, headers=None):
        parts = urllib.parse.urlparse(url)
        query = urllib.parse.parse_qs(parts.query)
        if "/sq/" in parts.path:
            self.media.ensure()
            n = int(parts.path.split("/sq/")[1].split("/")[0])
            with open(self.media.live[n % len(self.media.live)][0], "rb") as fh:
                data = fh.read()
            return 200, {"content-type": "video/mp2t", "content-length": str(len(data))}, io.BytesIO(data)
        itag = int(query.get("itag", ["0"])[0])
        vid = query.get("id", [""])[0]
        self.media.ensure()
        path = self.media.path(itag)
        if path is None:
            return 404, {}, io.BytesIO(b"")
        size = os.path.getsize(path)
        rng = (headers or {}).get("Range") or (headers or {}).get("range")
        start, end = 0, size - 1
        if rng and rng.startswith("bytes="):
            a, _, b = rng[6:].partition("-")
            start = int(a) if a else 0
            end = min(int(b), size - 1) if b else size - 1
        # the "needs a PO token" behaviour: the first bytes answer, further on 403
        if vid == MUXED_ONLY and itag != 18 and start > 4096:
            return 403, {"content-type": "text/plain", "content-length": "0"}, io.BytesIO(b"")
        if start >= size:
            return 416, {"content-range": "bytes */%d" % size, "content-length": "0"}, io.BytesIO(b"")
        with open(path, "rb") as fh:
            fh.seek(start)
            data = fh.read(end - start + 1)
        ctype = "audio/mp4" if itag == 140 else "video/mp4"
        hdrs = {"content-type": ctype, "content-length": str(len(data)), "accept-ranges": "bytes"}
        status = 200
        if rng:
            status = 206
            hdrs["content-range"] = "bytes %d-%d/%d" % (start, start + len(data) - 1, size)
        return status, hdrs, io.BytesIO(data)

    # -- InnerTube ---------------------------------------------------------------------------------------------

    @staticmethod
    def _ok(text, ctype):
        data = text.encode("utf-8")
        return Response(200, {"content-type": ctype, "content-length": str(len(data))}, data)

    def _search(self, payload):
        if "continuation" in payload:
            page = int(payload["continuation"].split("-")[-1])
            items = [_video_renderer(page * 12 + i, CHANNELS[i % 3]) for i in range(12)]
            cont = [{"continuationItemRenderer": {"continuationEndpoint": {
                "continuationCommand": {"token": "mock-search-%d" % (page + 1)}}}}] if page < 4 else []
            return {"onResponseReceivedCommands": [{"appendContinuationItemsAction": {"continuationItems": [
                {"itemSectionRenderer": {"contents": items}}] + cont}}]}
        query = payload.get("query", "")
        seed = sum(ord(c) for c in query) % 20
        contents = list(AD_ITEMS)
        if "params" not in payload:
            ch = CHANNELS[seed % 3]
            contents.append({"channelRenderer": {"channelId": ch[0], "title": _simple(ch[1]),
                                                 "subscriberCountText": _simple(ch[2]),
                                                 "videoCountText": _simple("%d mil suscriptores" % (100 + seed)),
                                                 "thumbnail": {"thumbnails": [{"url": "//yt3.ggpht.com/mock=s88", "width": 88}]}}})
        contents += [_video_renderer(seed + i, CHANNELS[(seed + i) % 3]) for i in range(12)]
        contents.insert(len(AD_ITEMS) + 2, {"videoRenderer": {
            "videoId": LIVE, "title": _text("Transmisión de prueba en vivo"),
            "thumbnail": {"thumbnails": [{"url": "https://i.ytimg.com/vi/%s/hqdefault_live.jpg" % LIVE, "width": 480}]},
            "ownerText": {"runs": [{"text": CHANNELS[2][1], "navigationEndpoint": {"browseEndpoint": {"browseId": CHANNELS[2][0]}}}]},
            "viewCountText": _text("85 personas mirando"),
            "badges": [{"metadataBadgeRenderer": {"style": "BADGE_STYLE_TYPE_LIVE_NOW", "label": "EN VIVO"}}]}})
        contents.append({"reelShelfRenderer": {"items": [{"shortsLockupViewModel": {
            "onTap": {"innertubeCommand": {"reelWatchEndpoint": {"videoId": video_id(900 + i)}}},
            "overlayMetadata": {"primaryText": _simple("Short %d" % i)}}} for i in range(3)]}})
        return {"contents": {"twoColumnSearchResultsRenderer": {"primaryContents": {"sectionListRenderer": {
            "contents": [{"itemSectionRenderer": {"contents": contents}},
                         {"continuationItemRenderer": {"continuationEndpoint": {
                             "continuationCommand": {"token": "mock-search-1"}}}}]}}}}}

    def _browse(self, payload):
        if payload.get("context", {}).get("client", {}).get("clientName") == "TVHTML5":
            return self._tv_browse(payload)
        if payload.get("browseId") == "VL" + WEB_ONLY_PLAYLIST:
            return self._web_playlist(WEB_ONLY_PLAYLIST)
        if "continuation" in payload:
            page = int(payload["continuation"].split("-")[-1])
            items = [{"richItemRenderer": {"content": _lockup(300 + page * 12 + i, CHANNELS[0], False)}}
                     for i in range(12)]
            return {"onResponseReceivedActions": [{"appendContinuationItemsAction": {"continuationItems": items}}]}
        cid = payload.get("browseId", "")
        channel = next((c for c in CHANNELS if c[0] == cid), CHANNELS[0])
        offset = 100 + CHANNELS.index(channel) * 40
        if payload.get("params") == "EglwbGF5bGlzdHPyBgQKAkIA":      # the playlists tab
            grid = [{"richItemRenderer": {"content": _playlist_lockup(p[0], p[1], p[2], channel)}} for p in PLAYLISTS]
            grid.append({"richItemRenderer": {"content": _playlist_lockup(WEB_ONLY_PLAYLIST, "Lista pública (web)", 5, channel)}})
        else:
            grid = [{"richItemRenderer": {"content": _lockup(offset + i, channel, False)}} for i in range(12)]
        grid.insert(3, {"richItemRenderer": {"content": {"adSlotRenderer": {}}}, "trackingParams": "t"})
        grid.append({"continuationItemRenderer": {"continuationEndpoint": {
            "continuationCommand": {"token": "mock-channel-1"}}}})
        return {
            "header": {"pageHeaderViewModel": {
                "title": {"dynamicTextViewModel": {"text": {"content": channel[1]}}},
                "image": {"decoratedAvatarViewModel": {"avatar": {"avatarViewModel": {"image": {"sources": [
                    {"url": "https://yt3.ggpht.com/mock=s176", "width": 176}]}}}}},
                "metadata": {"contentMetadataViewModel": {"metadataRows": [
                    {"metadataParts": [{"text": {"content": channel[2]}},
                                       {"text": {"content": "1.2 M de suscriptores"}}]}]}},
                "description": {"descriptionPreviewViewModel": {"description": {"content": "Canal de prueba."}}}}},
            "contents": {"twoColumnBrowseResultsRenderer": {"tabs": [{"tabRenderer": {"content": {
                "richGridRenderer": {"contents": grid}}}}]}},
        }

    def _next(self, payload):
        vid = payload.get("videoId", "")
        n = int(vid[-4:]) if vid[-4:].isdigit() else 0
        channel = CHANNELS[n % 3]
        if payload.get("context", {}).get("client", {}).get("clientName") == "TVHTML5":
            return {"contents": {"singleColumnWatchNextResults": {"results": {"results": {"contents": [
                {"itemSectionRenderer": {"contents": [{"videoMetadataRenderer": {
                    "likeButton": {"likeButtonRenderer": {"likeStatus": self.ratings.get(vid, "INDIFFERENT"),
                                                          "likeCountText": _simple("%d" % (1200 + n * 37))}},
                    "owner": {"videoOwnerRenderer": {"subscribeButton": {"subscribeButtonRenderer": {
                        "subscribed": channel[0] in self.subscribed, "channelId": channel[0]}}}}}}]}}]}}}}}
        chapters = [{"chapterRenderer": {"title": _simple(t), "timeRangeStartMillis": ms}}
                    for t, ms in (("Inicio", 0), ("Parte 1", 20000), ("Parte 2", 45000), ("Final", 75000))]
        return {
            "contents": {"twoColumnWatchNextResults": {
                "results": {"results": {"contents": [
                    {"videoPrimaryInfoRenderer": {"viewCount": {"videoViewCountRenderer": {
                        "viewCount": _simple("12,345 vistas")}}, "dateText": _simple("8 dic 2026")}},
                    {"videoSecondaryInfoRenderer": {"owner": {"videoOwnerRenderer": {
                        "title": {"runs": [{"text": channel[1], "navigationEndpoint": {
                            "browseEndpoint": {"browseId": channel[0]}}}]},
                        "thumbnail": {"thumbnails": [{"url": "https://yt3.ggpht.com/mock=s88", "width": 88}]},
                        "subscriberCountText": _simple("1.2 M de suscriptores")}}}}]}},
                "secondaryResults": {"secondaryResults": {"results":
                    [_lockup(n + 1 + i, CHANNELS[(n + 1 + i) % 3]) for i in range(10)] +
                    [{"adSlotRenderer": {}}]}}}},
            "playerOverlays": {"playerOverlayRenderer": {"decoratedPlayerBarRenderer": {"decoratedPlayerBarRenderer": {
                "playerBar": {"multiMarkersPlayerBarRenderer": {"markersMap": [
                    {"key": "DESCRIPTION_CHAPTERS", "value": {"chapters": chapters}}]}}}}}},
        }

    def _player(self, payload):
        vid = payload.get("videoId", "")
        client = payload["context"]["client"]["clientName"]
        if vid == AGE_GATED:
            return {"playabilityStatus": {"status": "LOGIN_REQUIRED", "reason": "Confirma tu edad",
                                          "desktopLegacyAgeGateReason": 1}}
        if client == "VISIONOS" or self.bot_all:
            # the bot check, as it refuses a client: the bridge goes on with the next one
            return {"playabilityStatus": {"status": "LOGIN_REQUIRED",
                                          "reason": "Sign in to confirm you're not a bot"}}
        if not vid.startswith("mock"):
            return {"playabilityStatus": {"status": "ERROR", "reason": "Video no disponible"}}
        tracking = {"videostatsPlaybackUrl": {"baseUrl": "https://s.youtube.com/api/stats/playback?docid=%s&ei=mockEI" % vid},
                    "videostatsWatchtimeUrl": {"baseUrl": "https://s.youtube.com/api/stats/watchtime?docid=%s&ei=mockEI" % vid}}
        if vid == LIVE:
            return {"playabilityStatus": {"status": "OK"}, "playbackTracking": tracking,
                    "videoDetails": {"videoId": vid, "title": "Transmisión de prueba en vivo", "lengthSeconds": "0",
                                     "author": CHANNELS[2][1], "channelId": CHANNELS[2][0], "isLive": True,
                                     "isLiveContent": True, "shortDescription": "Una transmisión en vivo de prueba."},
                    "streamingData": {"expiresInSeconds": "21540", "adaptiveFormats": [],
                                      "hlsManifestUrl": "https://manifest.googlevideo.com/api/manifest/hls_variant/"
                                                        "expire/%d/id/%s/file/index.m3u8" % (int(time.time()) + 21540, vid)}}
        self.media.ensure()
        n = int(vid[-4:]) if vid[-4:].isdigit() else 0
        channel = CHANNELS[n % 3]
        expire = int(time.time()) + 6 * 3600
        adaptive, formats = [], []
        for itag, info in sorted(self.media.info.items()):
            url = "https://rr1---sn-mock.googlevideo.com/videoplayback?id=%s&itag=%d&clen=%d&expire=%d" % (
                vid, itag, info["size"], expire)
            if info["kind"] == "muxed":
                formats.append({"itag": itag, "url": url, "mimeType": 'video/mp4; codecs="avc1.42001E, mp4a.40.2"',
                                "width": 640, "height": 360, "bitrate": 500000, "contentLength": str(info["size"]),
                                "qualityLabel": "360p"})
                continue
            entry = {"itag": itag, "url": url, "contentLength": str(info["size"]),
                     "approxDurationMs": str(DURATION * 1000),
                     "initRange": {"start": str(info["init"][0]), "end": str(info["init"][1])},
                     "indexRange": {"start": str(info["index"][0]), "end": str(info["index"][1])}}
            if info["kind"] == "audio":
                entry.update({"mimeType": 'audio/mp4; codecs="mp4a.40.2"', "bitrate": 130000,
                              "audioSampleRate": "44100", "audioChannels": 2})
            else:
                entry.update({"mimeType": 'video/mp4; codecs="%s"' % ("avc1.4d401e" if itag == 134 else "avc1.64001f"),
                              "width": info["width"], "height": info["height"], "fps": 24,
                              "bitrate": 400000 if itag == 134 else 900000,
                              "qualityLabel": "%dp" % info["height"]})
            adaptive.append(entry)
        return {
            "playabilityStatus": {"status": "OK"},
            "videoDetails": {"videoId": vid, "title": TITLES[n % len(TITLES)] + " #%d" % n,
                             "lengthSeconds": str(DURATION), "author": channel[1], "channelId": channel[0],
                             "shortDescription": "Video de prueba del modo demo.", "isLive": False},
            "streamingData": {"formats": formats, "adaptiveFormats": adaptive},
            "captions": {"playerCaptionsTracklistRenderer": {"captionTracks": [
                {"baseUrl": "https://www.youtube.com/api/timedtext?v=%s&lang=es" % vid, "languageCode": "es",
                 "name": _simple("Español"), "kind": ""}]}},
            "adPlacements": [{"adPlacementRenderer": {}}, {"adPlacementRenderer": {}}],
            "playerAds": [{"playerLegacyDesktopWatchAdsRenderer": {}}],
            "playbackTracking": tracking,
            "storyboards": {"playerStoryboardSpecRenderer": {"spec": (
                "https://i.ytimg.com/sb/%s/storyboard3_L$L/$N.jpg?sqp=mock|48#27#45#10#10#0#default#rs$A|"
                "160#90#45#5#5#2000#M$M#rs$mock" % vid)}},
        }

    # -- the account ---------------------------------------------------------------------------------------------

    def _authorised(self):
        auth = self._local.headers.get("Authorization") or ""
        if not auth.startswith("Bearer mock-access-"):
            return False
        if self.refuse_once:
            self.refuse_once = False
            return False
        return True

    def _oauth(self, path, fields):
        if path == "/o/oauth2/device/code":
            self.polls = 0
            return self._ok(json.dumps({"device_code": "mock-device", "user_code": "VTD-MOCK",
                                        "verification_url": "https://www.youtube.com/activate",
                                        "expires_in": 1800, "interval": 2}), "application/json")
        if fields.get("grant_type") == "refresh_token":
            if fields.get("refresh_token") != "mock-refresh":
                return Response(400, {"content-type": "application/json"}, b'{"error":"invalid_grant"}')
        elif fields.get("code") == "mock-device":
            self.polls += 1
            if self.polls < 2:   # the viewer is still typing the code on the phone
                return Response(428, {"content-type": "application/json"}, b'{"error":"authorization_pending"}')
        else:
            return Response(400, {"content-type": "application/json"}, b'{"error":"invalid_grant"}')
        self.issued += 1
        doc = {"access_token": "mock-access-%d" % self.issued, "expires_in": 3600, "token_type": "Bearer"}
        if fields.get("grant_type") != "refresh_token":
            doc["refresh_token"] = "mock-refresh"
        return self._ok(json.dumps(doc), "application/json")

    def _tv_browse(self, payload):
        token = payload.get("continuation") or ""
        if token.startswith("mock-tv-"):
            _, _, bid, page = token.split("-", 3)
            page = int(page)
            tiles = [_tile(700 + page * 12 + i, CHANNELS[i % 3]) for i in range(12)]
            return {"continuationContents": {"gridContinuation": {
                "items": tiles, "continuations": [{"nextContinuationData": {
                    "continuation": "mock-tv-%s-%d" % (bid, page + 1)}}] if page < 3 else []}}}
        bid = payload.get("browseId", "")
        if bid == "FEwhat_to_watch":
            return _tv_page([
                _shelf("Recomendados", [_tile(600 + i, CHANNELS[i % 3]) for i in range(12)]),
                _shelf("En vivo ahora", [_tile(0, CHANNELS[2], live=True)] +
                       [_tile(640 + i, CHANNELS[2]) for i in range(5)]),
                _shelf("Listas para ti", [_playlist_tile(p[0], p[1], p[2]) for p in PLAYLISTS]),
                _shelf("Música", [_tile(660 + i, CHANNELS[1]) for i in range(10)]),
            ])
        if bid == "FEsubscriptions":
            mine = [c for c in CHANNELS if c[0] in self.subscribed] or CHANNELS[:1]
            return _tv_page([_grid([_tile(700 + i, mine[i % len(mine)]) for i in range(12)])], "mock-tv-FEsubscriptions-1")
        if bid == "FEhistory":
            return _tv_page([_grid([_tile(300 + i, CHANNELS[i % 3], watched=20 + i * 6) for i in range(12)])])
        if bid == "FEplaylist_aggregation":
            return _tv_page([_grid([_playlist_tile("WL", "Ver más tarde", 5), _playlist_tile("LL", "Videos que me gustan", 9)] +
                                   [_playlist_tile(p[0], p[1], p[2]) for p in PLAYLISTS])])
        if bid.startswith("VL"):
            pid = bid[2:]
            if pid == WEB_ONLY_PLAYLIST:
                return _tv_page([])
            names = dict((p[0], (p[1], p[2])) for p in PLAYLISTS)
            names.update({"WL": ("Ver más tarde", 5), "LL": ("Videos que me gustan", 9)})
            title, count = names.get(pid, ("Lista de prueba", 7))
            seed = 800 + sum(ord(c) for c in pid) % 50
            doc = _tv_page([_grid([_tile(seed + i, CHANNELS[i % 3]) for i in range(count)])])
            doc["header"] = {"playlistHeaderRenderer": {"title": _simple(title), "ownerText": _text(ACCOUNT_NAME),
                                                        "numVideosText": _text("%d videos" % count)}}
            return doc
        return Response(400, {"content-type": "application/json"}, b'{"error":{"code":400}}')

    def _web_playlist(self, pid):
        items = [{"playlistVideoRenderer": {
            "videoId": video_id(850 + i), "title": _text(TITLES[i % len(TITLES)] + " #%d" % (850 + i)),
            "shortBylineText": {"runs": [{"text": CHANNELS[i % 3][1], "navigationEndpoint": {
                "browseEndpoint": {"browseId": CHANNELS[i % 3][0]}}}]},
            "lengthSeconds": "90", "lengthText": _simple("1:30"), "isPlayable": True,
            "videoInfo": {"runs": [{"text": "%d mil vistas" % (4 + i)}, {"text": " \u2022 "}, {"text": "hace 1 año"}]}}}
            for i in range(5)]
        return {"header": {"playlistHeaderRenderer": {"title": _simple("Lista pública (web)"),
                                                      "ownerText": _text(CHANNELS[1][1]),
                                                      "numVideosText": _text("5 videos")}},
                "contents": {"twoColumnBrowseResultsRenderer": {"tabs": [{"tabRenderer": {"content": {
                    "sectionListRenderer": {"contents": [{"itemSectionRenderer": {"contents": [
                        {"playlistVideoListRenderer": {"contents": items}}]}}]}}}}]}}}

    def _account_accounts_list(self, payload):
        return {"contents": [{"accountSectionListRenderer": {"contents": [{"accountItemSectionRenderer": {
            "contents": [{"accountItem": {"accountName": _simple(ACCOUNT_NAME), "isSelected": True}}]}}]}}]}

    def _rate(self, payload, rating):
        self.ratings[payload["target"]["videoId"]] = rating
        return {"responseContext": {}}

    def _like_like(self, payload):
        return self._rate(payload, "LIKE")

    def _like_dislike(self, payload):
        return self._rate(payload, "DISLIKE")

    def _like_removelike(self, payload):
        return self._rate(payload, "INDIFFERENT")

    def _browse_edit_playlist(self, payload):
        self.watch_later = getattr(self, "watch_later", [])
        self.watch_later.extend(a["addedVideoId"] for a in payload["actions"] if a["action"] == "ACTION_ADD_VIDEO")
        return {"status": "STATUS_SUCCEEDED"}

    def _subscription_subscribe(self, payload):
        self.subscribed.update(payload["channelIds"])
        return {"responseContext": {}}

    def _subscription_unsubscribe(self, payload):
        self.subscribed.difference_update(payload["channelIds"])
        return {"responseContext": {}}

    # -- the live stream ---------------------------------------------------------------------------------------

    def _hls(self, path):
        self.media.ensure()
        if "/hls_variant/" in path:
            text = ('#EXTM3U\n#EXT-X-INDEPENDENT-SEGMENTS\n'
                    '#EXT-X-STREAM-INF:BANDWIDTH=600000,CODECS="avc1.42001e,mp4a.40.2",RESOLUTION=640x360,FRAME-RATE=24\n'
                    'https://manifest.googlevideo.com/api/manifest/hls_playlist/id/%s/itag/93/playlist/index.m3u8\n' % LIVE)
            return self._ok(text, "application/vnd.apple.mpegurl")
        segs = self.media.live
        if not segs:
            return Response(404, {}, b"")
        loop = sum(d for _, d in segs)
        elapsed = time.time() - self.started + 30
        laps, into = divmod(elapsed, loop)
        n = int(laps) * len(segs)
        for _, d in segs:
            if into < d:
                break
            into -= d
            n += 1
        first = max(0, n - LIVE_WINDOW + 1)
        lines = ["#EXTM3U", "#EXT-X-VERSION:3", "#EXT-X-TARGETDURATION:%d" % (int(max(d for _, d in segs)) + 1),
                 "#EXT-X-MEDIA-SEQUENCE:%d" % first, "#EXT-X-DISCONTINUITY-SEQUENCE:%d" % (first // len(segs))]
        for k in range(first, n + 1):
            if k and k % len(segs) == 0 and k != first:
                lines.append("#EXT-X-DISCONTINUITY")
            lines.append("#EXTINF:%.3f," % segs[k % len(segs)][1])
            lines.append("https://rr1---sn-mock.googlevideo.com/videoplayback/id/%s/itag/93/sq/%d/file/seg.ts" % (LIVE, k))
        return self._ok("\n".join(lines) + "\n", "application/vnd.apple.mpegurl")

    @staticmethod
    def _segments(vid):
        return [
            {"segment": [8.0, 14.0], "UUID": "mock-sponsor", "category": "sponsor", "actionType": "skip",
             "locked": 0, "votes": 5, "videoDuration": DURATION},
            {"segment": [30.0, 36.0], "UUID": "mock-selfpromo", "category": "selfpromo", "actionType": "skip",
             "locked": 0, "votes": 2, "videoDuration": DURATION},
            {"segment": [50.0, 50.0], "UUID": "mock-highlight", "category": "poi_highlight", "actionType": "poi",
             "locked": 0, "votes": 3, "videoDuration": DURATION},
            {"segment": [82.0, 90.0], "UUID": "mock-outro", "category": "outro", "actionType": "skip",
             "locked": 0, "votes": 1, "videoDuration": DURATION},
        ]

    @staticmethod
    def _rss(channel_id):
        channel = next((c for c in CHANNELS if c[0] == channel_id), None)
        if channel is None:
            return '<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"></feed>'
        offset = 500 + CHANNELS.index(channel) * 20
        entries = []
        for i in range(5):
            vid = video_id(offset + i)
            day = 9 - i - CHANNELS.index(channel)
            entries.append(
                '<entry><yt:videoId>%s</yt:videoId><yt:channelId>%s</yt:channelId><title>%s</title>'
                '<link rel="alternate" href="https://www.youtube.com/watch?v=%s"/>'
                '<author><name>%s</name></author><published>2026-12-%02dT1%d:00:00+00:00</published>'
                '<media:group><media:community><media:statistics views="%d"/></media:community></media:group></entry>'
                % (vid, channel[0], TITLES[(offset + i) % len(TITLES)], vid, channel[1], max(day, 1), i, 1000 * (i + 1)))
        return ('<?xml version="1.0" encoding="UTF-8"?><feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" '
                'xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">%s</feed>'
                % "".join(entries))
