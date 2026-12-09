"""InnerTube replies made into the small shapes the TV app reads.

The parsers follow Playtube's (LowganDev/PlaytubePS4, src/youtube/parse.cpp): look for the renderers by name
anywhere in the reply instead of following one fixed path, since YouTube moves them around often.

Shapes handed to the TV:
  video   {type, id, title, channel, channelId, duration, durationText, views, published, publishedAt,
           thumb, live, short}
  channel {type, id, title, thumb, subs, handle}
  page    {items: [...], cont: token or None}
"""

import json
import re
import xml.etree.ElementTree as ET

MAX_ITEMS = 200
MAX_DEPTH = 96
MAX_DESCRIPTION = 16 * 1024

_VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")


class ParseError(Exception):
    pass


def loads(text):
    try:
        return json.loads(text)
    except ValueError:
        raise ParseError("not JSON")


# ---------------------------------------------------------------------------------------------------------------
# Small readers


def at(node, *keys):
    for key in keys:
        if isinstance(node, dict):
            node = node.get(key)
        elif isinstance(node, list) and isinstance(key, int) and -len(node) <= key < len(node):
            node = node[key]
        else:
            return None
    return node


def text_of(value):
    """A text of any of YouTube's shapes: "x", {simpleText}, {runs:[{text}]} or {content}."""
    if value is None:
        return ""
    if isinstance(value, str):
        return value
    if isinstance(value, dict):
        if isinstance(value.get("simpleText"), str):
            return value["simpleText"]
        runs = value.get("runs")
        if isinstance(runs, list):
            return "".join(r.get("text", "") for r in runs if isinstance(r, dict) and isinstance(r.get("text"), str))
        if isinstance(value.get("content"), str):
            return value["content"]
    return ""


def https(url):
    if not isinstance(url, str):
        return ""
    if url.startswith("//"):
        return "https:" + url
    return url if url.startswith("https://") else ""


def best_image(images, max_width=720):
    """The largest picture at most max_width wide (else the smallest), from [{url, width}]."""
    best, best_w, smallest, smallest_w = "", -1, "", -1
    for image in images or []:
        if not isinstance(image, dict):
            continue
        url = https(image.get("url"))
        width = image.get("width") or 0
        if not url:
            continue
        if width <= max_width and width > best_w:
            best, best_w = url, width
        if smallest_w < 0 or width < smallest_w:
            smallest, smallest_w = url, width
    return best or smallest


def video_thumb(video_id):
    # 320x180, 16:9 and light: what a card on a TV needs
    return "https://i.ytimg.com/vi/%s/mqdefault.jpg" % video_id


def parse_duration(text):
    """'1:02:03' -> 3723; 0 when it is not a duration."""
    if not isinstance(text, str):
        return 0
    parts = text.strip().split(":")
    if len(parts) < 2 or len(parts) > 3 or not all(p.isdigit() for p in parts):
        return 0
    total = 0
    for part in parts:
        total = total * 60 + int(part)
    return total


def valid_video_id(value):
    return isinstance(value, str) and bool(_VIDEO_ID.match(value))


def walk(node, keys, skip=(), depth=0):
    """Every (key, value) whose key is in keys, anywhere below node, in the reply's order."""
    if depth > MAX_DEPTH:
        return
    if isinstance(node, dict):
        for key, value in node.items():
            if key in keys:
                yield key, value
            if key not in skip:
                for found in walk(value, keys, skip, depth + 1):
                    yield found
    elif isinstance(node, list):
        for value in node:
            for found in walk(value, keys, skip, depth + 1):
                yield found


def first(node, key):
    for _, value in walk(node, (key,)):
        return value
    return None


def _add(items, seen, item):
    if item and item.get("id") and item["id"] not in seen and len(items) < MAX_ITEMS:
        seen.add(item["id"])
        items.append(item)


def continuation_of(root):
    """The token of the last 'load more' item (headers, chips and side panels have their own)."""
    token = None
    for _, renderer in walk(root, ("continuationItemRenderer",),
                            skip=("header", "engagementPanels", "chipBar", "engagementPanel")):
        found = at(renderer, "continuationEndpoint", "continuationCommand", "token")
        if not found:
            found = at(renderer, "button", "buttonRenderer", "command", "continuationCommand", "token")
        if isinstance(found, str) and found:
            token = found
    return token


# ---------------------------------------------------------------------------------------------------------------
# Items


def _video(video_id, **fields):
    item = {"type": "video", "id": video_id, "title": "", "channel": "", "channelId": "", "duration": 0,
            "durationText": "", "views": "", "published": "", "publishedAt": None,
            "thumb": video_thumb(video_id), "live": False, "short": False}
    item.update(fields)
    return item


def from_video_renderer(r):
    vid = r.get("videoId") if isinstance(r, dict) else None
    if not valid_video_id(vid):
        return None
    owner = r.get("ownerText") or r.get("longBylineText") or r.get("shortBylineText")
    channel_id = at(owner, "runs", 0, "navigationEndpoint", "browseEndpoint", "browseId") or ""
    duration_text = text_of(r.get("lengthText"))
    live = not duration_text and r.get("upcomingEventData") is None
    for _, badge in walk(r.get("badges"), ("metadataBadgeRenderer",)):
        if isinstance(badge, dict) and badge.get("style") == "BADGE_STYLE_TYPE_LIVE_NOW":
            live = True
    for _, overlay in walk(r.get("thumbnailOverlays"), ("thumbnailOverlayTimeStatusRenderer",)):
        if isinstance(overlay, dict) and overlay.get("style") == "LIVE":
            live = True
    return _video(vid, title=text_of(r.get("title")), channel=text_of(owner), channelId=channel_id,
                  durationText=duration_text, duration=parse_duration(duration_text),
                  views=text_of(r.get("viewCountText")) or text_of(r.get("shortViewCountText")),
                  published=text_of(r.get("publishedTimeText")), live=live)


def _metadata_rows(content_metadata):
    rows = []
    for row in (at(content_metadata, "metadataRows") or [])[:8]:
        parts = []
        for part in (at(row, "metadataParts") or [])[:8]:
            value = text_of(at(part, "text"))
            if value:
                parts.append(value)
        if parts:
            rows.append(parts)
    return rows


def from_lockup(lockup):
    if not isinstance(lockup, dict) or lockup.get("contentType") != "LOCKUP_CONTENT_TYPE_VIDEO":
        return None
    vid = lockup.get("contentId")
    if not valid_video_id(vid):
        return None
    meta = at(lockup, "metadata", "lockupMetadataViewModel")
    rows = _metadata_rows(at(meta, "metadata", "contentMetadataViewModel"))
    channel, stats = "", []
    if len(rows) >= 2:      # channel, then views · date (related videos, search)
        channel, stats = rows[0][0], rows[1]
    elif rows:              # views · date (a channel's own videos)
        stats = rows[0]
    channel_id = ""
    for _, endpoint in walk(meta, ("browseEndpoint",)):
        browse_id = at(endpoint, "browseId")
        if isinstance(browse_id, str) and browse_id.startswith("UC"):
            channel_id = browse_id
            break
    duration_text, live = "", False
    for _, badge in walk(lockup.get("contentImage"), ("thumbnailBadgeViewModel",)):
        label = at(badge, "text") or ""
        if at(badge, "badgeStyle") == "THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE":
            live = True
        elif not duration_text and parse_duration(label) > 0:
            duration_text = label
    return _video(vid, title=text_of(at(meta, "title")), channel=channel, channelId=channel_id,
                  views=stats[0] if stats else "", published=stats[1] if len(stats) > 1 else "",
                  durationText=duration_text, duration=parse_duration(duration_text), live=live)


def jpeg_thumbnail(url):
    """A video picture as JPEG (YouTube may answer WebP, which old TV engines cannot show)."""
    m = re.search(r"/(vi|vi_webp|vi_lc)/([A-Za-z0-9_-]{11})/", url or "")
    if not m:
        return url
    return "https://i.ytimg.com/vi/%s/mqdefault.jpg" % m.group(2)


def from_playlist_lockup(lockup):
    if not isinstance(lockup, dict) or lockup.get("contentType") not in ("LOCKUP_CONTENT_TYPE_PLAYLIST",
                                                                         "LOCKUP_CONTENT_TYPE_PODCAST"):
        return None
    pid = lockup.get("contentId") or ""
    if not pid or pid.startswith("RD"):          # mixes are endless radios, not lists
        return None
    meta = at(lockup, "metadata", "lockupMetadataViewModel")
    rows = _metadata_rows(at(meta, "metadata", "contentMetadataViewModel"))
    channel = rows[0][0] if rows and len(rows[0]) >= 2 else ""
    image = at(lockup, "contentImage", "collectionThumbnailViewModel", "primaryThumbnail")
    thumb = jpeg_thumbnail(best_image(at(image, "thumbnailViewModel", "image", "sources")))
    count = ""
    for _, badge in walk(image, ("thumbnailBadgeViewModel",)):
        count = at(badge, "text") or ""
        if count:
            break
    return {"type": "playlist", "id": pid, "title": text_of(at(meta, "title")), "channel": channel,
            "count": count, "thumb": thumb}


def from_any_lockup(lockup):
    return from_lockup(lockup) or from_playlist_lockup(lockup)


def from_shorts_lockup(lockup):
    vid = at(lockup, "onTap", "innertubeCommand", "reelWatchEndpoint", "videoId")
    if not valid_video_id(vid):
        return None
    overlay = at(lockup, "overlayMetadata")
    return _video(vid, title=text_of(at(overlay, "primaryText")), views=text_of(at(overlay, "secondaryText")),
                  short=True)


def from_channel_renderer(r):
    cid = at(r, "channelId")
    if not isinstance(cid, str) or not cid.startswith("UC") or len(cid) > 64:
        return None
    # in this renderer subscriberCountText holds the handle and videoCountText the subscribers
    handle = text_of(at(r, "subscriberCountText"))
    subs = text_of(at(r, "videoCountText"))
    if not handle.startswith("@"):
        handle, subs = "", handle or subs
    return {"type": "channel", "id": cid, "title": text_of(at(r, "title")), "handle": handle, "subs": subs,
            "thumb": best_image(at(r, "thumbnail", "thumbnails"), 176)}


# ---------------------------------------------------------------------------------------------------------------
# Pages


def parse_search(doc):
    items, seen = [], set()
    shorts, shorts_seen = [], set()
    for key, value in walk(doc, ("videoRenderer", "lockupViewModel", "shortsLockupViewModel",
                                 "reelItemRenderer", "channelRenderer")):
        if key == "channelRenderer":
            _add(items, seen, from_channel_renderer(value))
        elif key == "videoRenderer":
            _add(items, seen, from_video_renderer(value))
        elif key == "lockupViewModel":
            _add(items, seen, from_any_lockup(value))
        elif key == "shortsLockupViewModel":
            _add(shorts, shorts_seen, from_shorts_lockup(value))
        elif key == "reelItemRenderer" and valid_video_id(at(value, "videoId")):
            _add(shorts, shorts_seen, _video(value["videoId"], title=text_of(value.get("headline")), short=True))
    # a plain search's Shorts shelf is left out; a search that finds only Shorts gives them
    return {"items": items or shorts, "cont": continuation_of(doc)}


def parse_channel(doc):
    channel = {"title": "", "thumb": "", "handle": "", "subs": "", "description": "", "banner": ""}
    header = first(doc, "pageHeaderViewModel")
    if header is not None:
        title = at(header, "title")
        if at(title, "dynamicTextViewModel") is not None:
            title = at(title, "dynamicTextViewModel", "text")
        channel["title"] = text_of(title)
        avatar = at(header, "image", "decoratedAvatarViewModel", "avatar", "avatarViewModel", "image", "sources")
        channel["thumb"] = best_image(avatar, 176)
        for row in _metadata_rows(at(header, "metadata", "contentMetadataViewModel")):
            for part in row:
                if part.startswith("@") and not channel["handle"]:
                    channel["handle"] = part
                elif channel["handle"] and not channel["subs"]:
                    channel["subs"] = part
        channel["description"] = text_of(at(header, "description", "descriptionPreviewViewModel", "description"))
        channel["banner"] = best_image(at(header, "banner", "imageBannerViewModel", "image", "sources"), 2560)
    else:
        old = first(doc, "c4TabbedHeaderRenderer")
        if old is not None:
            channel["title"] = text_of(old.get("title"))
            channel["thumb"] = best_image(at(old, "avatar", "thumbnails"), 176)
            channel["subs"] = text_of(old.get("subscriberCountText"))
            channel["handle"] = text_of(old.get("channelHandleText"))
    if not channel["title"]:
        meta = first(doc, "channelMetadataRenderer")
        if isinstance(meta, dict):
            channel["title"] = meta.get("title") or ""
            channel["description"] = channel["description"] or meta.get("description") or ""
            channel["thumb"] = channel["thumb"] or best_image(at(meta, "avatar", "thumbnails"), 176)
    grid = first(doc, "richGridRenderer")
    page = parse_videos(grid if grid is not None else doc)
    return {"channel": channel, "items": page["items"], "cont": page["cont"]}


def parse_videos(doc):
    """A channel's grid, or the next part of it."""
    items, seen = [], set()
    for key, value in walk(doc, ("lockupViewModel", "videoRenderer", "gridVideoRenderer", "shortsLockupViewModel")):
        if key == "lockupViewModel":
            _add(items, seen, from_any_lockup(value))
        elif key == "shortsLockupViewModel":
            _add(items, seen, from_shorts_lockup(value))
        else:
            _add(items, seen, from_video_renderer(value))
    return {"items": items, "cont": continuation_of(doc)}


def parse_next(doc):
    secondary = first(doc, "secondaryResults")
    scope = secondary if secondary is not None else doc
    related, seen = [], set()
    for key, value in walk(scope, ("lockupViewModel", "compactVideoRenderer")):
        _add(related, seen, from_lockup(value) if key == "lockupViewModel" else from_video_renderer(value))
    about = first(doc, "videoPrimaryInfoRenderer") or first(doc, "videoMetadataRenderer")
    owner = first(doc, "videoOwnerRenderer")
    result = {
        "related": related,
        "views": text_of(at(about, "viewCount", "videoViewCountRenderer", "viewCount")),
        "date": text_of(at(about, "dateText")),
        "owner": None,
        "chapters": [],
    }
    if isinstance(owner, dict):
        result["owner"] = {
            "title": text_of(owner.get("title")),
            "id": at(owner, "title", "runs", 0, "navigationEndpoint", "browseEndpoint", "browseId") or "",
            "thumb": best_image(at(owner, "thumbnail", "thumbnails"), 176),
            "subs": text_of(owner.get("subscriberCountText")),
        }
    # the chapters of the player's bar, in order of start, from 0
    markers = at(doc, "playerOverlays", "playerOverlayRenderer", "decoratedPlayerBarRenderer",
                 "decoratedPlayerBarRenderer", "playerBar", "multiMarkersPlayerBarRenderer", "markersMap") or []
    chapters = []
    for marker in markers:
        for entry in at(marker, "value", "chapters") or []:
            chapter = at(entry, "chapterRenderer")
            start_ms = at(chapter, "timeRangeStartMillis")
            if not isinstance(start_ms, (int, float)) or start_ms < 0:
                continue
            start = start_ms / 1000.0
            if chapters and start <= chapters[-1]["start"]:
                continue
            chapters.append({"title": text_of(at(chapter, "title")), "start": start})
        if chapters:
            break
    if len(chapters) >= 2 and chapters[0]["start"] == 0:
        result["chapters"] = chapters
    return result


# ---------------------------------------------------------------------------------------------------------------
# Player

_MIME = re.compile(r'^\s*([a-z]+)/([a-z0-9.+-]+)\s*(?:;\s*codecs="([^"]*)")?', re.I)


def _range(value):
    try:
        return (int(value["start"]), int(value["end"]))
    except (KeyError, TypeError, ValueError):
        return None


def _int(value, default=0):
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def parse_format(entry, muxed):
    url = https(at(entry, "url"))
    if not url:
        return None  # a signature to decipher: not used (as Playtube)
    match = _MIME.match(at(entry, "mimeType") or "")
    if not match:
        return None
    kind, container, codecs = match.group(1).lower(), match.group(2).lower(), (match.group(3) or "").strip()
    track = at(entry, "audioTrack") or {}
    return {
        "itag": _int(at(entry, "itag")),
        "url": url,
        "mime": "%s/%s" % (kind, container),
        "kind": kind,
        "container": container,
        "codecs": codecs,
        "muxed": muxed,
        "width": _int(at(entry, "width")),
        "height": _int(at(entry, "height")),
        "fps": _int(at(entry, "fps")),
        "bitrate": _int(at(entry, "bitrate")) or _int(at(entry, "averageBitrate")),
        "clen": _int(at(entry, "contentLength")),
        "approxMs": _int(at(entry, "approxDurationMs")),
        "init": _range(at(entry, "initRange")),
        "index": _range(at(entry, "indexRange")),
        "sampleRate": _int(at(entry, "audioSampleRate")),
        "channels": _int(at(entry, "audioChannels"), 2),
        "drc": bool(at(entry, "isDrc")),
        "audioDefault": bool(track.get("audioIsDefault", True)),
        "audioTrackId": track.get("id") or "",
        "audioTrackName": track.get("displayName") or "",
        "quality": at(entry, "qualityLabel") or "",
    }


def parse_player(doc):
    status = at(doc, "playabilityStatus") or {}
    state = status.get("status") or ""
    reason = status.get("reason") or text_of(at(status, "errorScreen", "playerErrorMessageRenderer", "subreason"))
    details = at(doc, "videoDetails") or {}
    reply = {
        "playable": state == "OK",
        "status": state,
        "reason": reason,
        # a refusal of the bot check (as Playtube tells it apart from an age gate)
        "botCheck": state == "LOGIN_REQUIRED" and bool(reason) and status.get("desktopLegacyAgeGateReason") is None
                    and status.get("messages") is None and status.get("errorScreen") is None,
        "ageGate": state == "LOGIN_REQUIRED" and status.get("desktopLegacyAgeGateReason") is not None,
        "title": details.get("title") or "",
        "description": (details.get("shortDescription") or "")[:MAX_DESCRIPTION],
        "channel": details.get("author") or "",
        "channelId": details.get("channelId") or "",
        "duration": _int(details.get("lengthSeconds")),
        "live": bool(details.get("isLive")),
        "formats": [],
        "hls": "",
        "captions": [],
    }
    streaming = at(doc, "streamingData") or {}
    for name, muxed in (("formats", True), ("adaptiveFormats", False)):
        for entry in streaming.get(name) or []:
            fmt = parse_format(entry, muxed)
            if fmt and len(reply["formats"]) < MAX_ITEMS:
                reply["formats"].append(fmt)
    reply["hls"] = https(streaming.get("hlsManifestUrl"))
    for track in at(doc, "captions", "playerCaptionsTracklistRenderer", "captionTracks") or []:
        url = https(at(track, "baseUrl"))
        if url:
            reply["captions"].append({"url": url, "lang": at(track, "languageCode") or "",
                                      "name": text_of(at(track, "name")), "auto": at(track, "kind") == "asr"})
    reply["storyboard"] = parse_storyboard(at(doc, "storyboards", "playerStoryboardSpecRenderer", "spec"),
                                           reply["duration"])
    return reply


MAX_PREVIEW_WIDTH = 320
MAX_SHEETS = 200


def parse_storyboard(spec, duration):
    """YouTube's seek preview pictures ("storyboards"), after Playtube's parseStoryboard: from the spec
    "base|w#h#count#cols#rows#interval#name#sigh|..." the largest level at most 320 pixels wide, with the address
    of each of its sheets. None when there is none or it cannot be read."""
    if not isinstance(spec, str) or not spec or len(spec) > 8192:
        return None
    parts = spec.split("|")
    if len(parts) < 2 or not parts[0].startswith("https://"):
        return None

    def number(text):
        return int(text) if text.isdigit() and len(text) <= 9 else -1

    best = None
    for level, part in enumerate(parts[1:]):
        f = part.split("#")
        if len(f) < 7:
            continue
        width, height, count, cols, rows, interval = [number(x) for x in f[:6]]
        if min(width, height, count, cols, rows) <= 0 or interval < 0 or width > MAX_PREVIEW_WIDTH or \
                width * cols > 4096 or height * rows > 4096:
            continue
        if interval == 0:  # spread over the video
            if duration <= 0:
                continue
            interval = duration * 1000 // count
        if best is None or width > best["width"]:
            best = {"width": width, "height": height, "count": count, "cols": cols, "rows": rows,
                    "interval": max(interval, 1), "level": level, "name": f[6], "sigh": f[7] if len(f) > 7 else ""}
    if best is None:
        return None
    sheets = []
    per_sheet = best["cols"] * best["rows"]
    for sheet in range(min(MAX_SHEETS, (best["count"] + per_sheet - 1) // per_sheet)):
        url = parts[0].replace("$L", str(best["level"])).replace("$N", best["name"].replace("$M", str(sheet)))
        if best["sigh"]:
            url += ("&" if "?" in url else "?") + "sigh=" + best["sigh"]
        sheets.append(url)
    return {"width": best["width"], "height": best["height"], "count": best["count"], "cols": best["cols"],
            "rows": best["rows"], "interval": best["interval"], "sheets": sheets}


# ---------------------------------------------------------------------------------------------------------------
# Other services


def parse_visitor_data(text):
    if text.startswith(")]}'"):
        text = text[4:]
    try:
        value = at(json.loads(text), 0, 2, 0, 0, 13)
    except ValueError:
        return ""
    return value if isinstance(value, str) else ""


def parse_suggestions(text):
    try:
        doc = json.loads(text)
    except ValueError:
        # the endpoint sometimes wraps its JSON in a callback
        match = re.search(r"\((\[.*\])\)\s*$", text, re.S)
        if not match:
            return []
        doc = json.loads(match.group(1))
    out = []
    for entry in at(doc, 1) or []:
        value = at(entry, 0) if isinstance(entry, list) else entry
        if isinstance(value, str) and value and len(out) < 20:
            out.append(value)
    return out


def parse_segments(doc):
    out = []
    if not isinstance(doc, list):
        return out
    for entry in doc[:MAX_ITEMS]:
        seg = at(entry, "segment")
        if not (isinstance(seg, list) and len(seg) == 2 and all(isinstance(x, (int, float)) for x in seg)):
            continue
        start, end = float(seg[0]), float(seg[1])
        category = at(entry, "category") or ""
        if start < 0 or (end < start) or (end == start and category != "poi_highlight"):
            continue
        out.append({"start": start, "end": end, "category": category, "uuid": at(entry, "UUID") or "",
                    "actionType": at(entry, "actionType") or "skip", "locked": bool(at(entry, "locked")),
                    "votes": _int(at(entry, "votes")), "videoDuration": at(entry, "videoDuration") or 0})
    return out


_ATOM = "{http://www.w3.org/2005/Atom}"
_YT = "{http://www.youtube.com/xml/schemas/2015}"
_MEDIA = "{http://search.yahoo.com/mrss/}"


def parse_rss(text):
    """A channel's feed (youtube.com/feeds/videos.xml): its last 15 videos."""
    try:
        root = ET.fromstring(text)
    except ET.ParseError:
        raise ParseError("feed: not XML")
    items = []
    for entry in root.findall(_ATOM + "entry"):
        vid = entry.findtext(_YT + "videoId") or ""
        if not valid_video_id(vid):
            continue
        views = ""
        stats = entry.find(_MEDIA + "group/" + _MEDIA + "community/" + _MEDIA + "statistics")
        if stats is not None and stats.get("views"):
            views = stats.get("views")
        link = entry.find(_ATOM + "link")
        short = link is not None and "/shorts/" in (link.get("href") or "")
        items.append(_video(vid, title=entry.findtext(_ATOM + "title") or "",
                            channel=entry.findtext(_ATOM + "author/" + _ATOM + "name") or "",
                            channelId=entry.findtext(_YT + "channelId") or "",
                            publishedAt=entry.findtext(_ATOM + "published") or None,
                            viewCount=int(views) if views.isdigit() else None, short=short))
    return items


# ---------------------------------------------------------------------------------------------------------------
# The TV client's pages (signed-in feeds, playlists), after Playtube's parseTiles


def _tile_item(tile):
    """A TV tile (YouTube's TV app) as a video or playlist card, or None."""
    kind = at(tile, "contentType")
    if kind not in ("TILE_CONTENT_TYPE_VIDEO", "TILE_CONTENT_TYPE_PLAYLIST"):
        return None
    playlist = kind == "TILE_CONTENT_TYPE_PLAYLIST"
    cid = at(tile, "contentId") or ""
    if not cid and not playlist:
        cid = at(tile, "onSelectCommand", "watchEndpoint", "videoId") or ""
    if not cid and playlist:
        browse = at(tile, "onSelectCommand", "browseEndpoint", "browseId") or ""
        cid = browse[2:] if browse.startswith("VL") else ""
    if not cid or (playlist and cid.startswith("RD")) or (not playlist and not valid_video_id(cid)):
        return None
    meta = at(tile, "metadata", "tileMetadataRenderer")
    parts = []
    for line in (at(meta, "lines") or [])[:4]:
        row = [text_of(at(i, "lineItemRenderer", "text")) for i in (at(line, "lineRenderer", "items") or [])[:8]]
        parts.append([p for p in row if p and p.strip() != "\u2022"])
    header = at(tile, "header", "tileHeaderRenderer")
    duration, live, watched = "", False, None
    for _, ov in walk(at(header, "thumbnailOverlays"), ("thumbnailOverlayTimeStatusRenderer",
                                                        "thumbnailOverlayResumePlaybackRenderer")):
        if "percentDurationWatched" in ov:
            watched = ov.get("percentDurationWatched")
        elif ov.get("style") == "LIVE":
            live = True
        else:
            duration = text_of(ov.get("text"))
    channel = parts[0][0] if parts and parts[0] else ""
    rest = [p for line in parts[1:] for p in line]
    if playlist:
        return {"type": "playlist", "id": cid, "title": text_of(at(meta, "title")), "channel": channel,
                "count": duration, "thumb": jpeg_thumbnail(best_image(at(header, "thumbnail", "thumbnails")))}
    return _video(cid, title=text_of(at(meta, "title")), channel=channel, views=rest[0] if rest else "",
                  published=rest[1] if len(rest) > 1 else "", durationText=duration,
                  duration=parse_duration(duration), live=live, watched=watched)


def parse_tiles(doc):
    """A page of YouTube's TV app: every card, the shelves they sit in (Home), and the next page."""
    items, seen = [], set()
    for _, tile in walk(doc, ("tileRenderer",)):
        item = _tile_item(tile)
        if item:
            _add(items, seen, item)
    shelves = []
    for _, shelf in walk(doc, ("shelfRenderer",)):
        title = text_of(shelf.get("title")) or text_of(at(shelf, "headerRenderer", "shelfHeaderRenderer", "title"))
        cards, mine = [], set()
        for _, tile in walk(shelf.get("content"), ("tileRenderer",)):
            item = _tile_item(tile)
            if item:
                _add(cards, mine, item)
        if cards:
            shelves.append({"title": title, "items": cards})
    cont = None
    for name in ("sectionListRenderer", "sectionListContinuation", "gridContinuation", "gridRenderer",
                 "playlistVideoListContinuation", "playlistVideoListRenderer"):
        section = first(doc, name)
        token = at(section, "continuations", 0, "nextContinuationData", "continuation")
        if token:
            cont = token
            break
    if not cont:
        cont = at(first(doc, "nextContinuationData"), "continuation") or continuation_of(doc)
    return {"items": items, "shelves": shelves, "cont": cont}


def parse_playlist_web(doc):
    """A playlist page of the web client (the TV client is tried first)."""
    items, seen = [], set()
    for _, r in walk(doc, ("playlistVideoRenderer",)):
        vid = r.get("videoId") or ""
        if not valid_video_id(vid) or r.get("isPlayable") is False:
            continue
        info = [p for p in (text_of(r.get("videoInfo")) or "").split(" \u2022 ") if p]
        byline = r.get("shortBylineText") or {}
        channel_id = at(byline, "runs", 0, "navigationEndpoint", "browseEndpoint", "browseId") or ""
        duration = _int(r.get("lengthSeconds"))
        _add(items, seen, _video(vid, title=text_of(r.get("title")), channel=text_of(byline), channelId=channel_id,
                                 views=info[0] if info else "", published=info[1] if len(info) > 1 else "",
                                 durationText=text_of(r.get("lengthText")), duration=duration))
    for _, lockup in walk(doc, ("lockupViewModel",)):
        item = from_lockup(lockup)
        if item:
            _add(items, seen, item)
    page = {"items": items, "shelves": [], "cont": continuation_of(doc)}
    header = first(doc, "playlistHeaderRenderer")
    if isinstance(header, dict):
        page["playlist"] = {"title": text_of(header.get("title")), "channel": text_of(header.get("ownerText")),
                            "count": text_of(header.get("numVideosText"))}
    else:
        view = first(doc, "pageHeaderViewModel") or {}
        rows = _metadata_rows(at(view, "metadata", "contentMetadataViewModel"))
        page["playlist"] = {"title": text_of(at(view, "title", "dynamicTextViewModel", "text")),
                            "channel": rows[0][0] if rows and rows[0] else "",
                            "count": next((p for row in rows for p in row if any(ch.isdigit() for ch in p)), "")}
    return page


def parse_video_state(doc):
    state = {"rating": "none", "subscribed": None, "channelId": "", "likes": ""}
    like = first(doc, "likeButtonRenderer")
    if isinstance(like, dict):
        status = like.get("likeStatus")
        state["rating"] = "like" if status == "LIKE" else ("dislike" if status == "DISLIKE" else "none")
        state["likes"] = text_of(like.get("likeCountText"))
    sub = first(doc, "subscribeButtonRenderer")
    if isinstance(sub, dict):
        state["subscribed"] = bool(sub.get("subscribed"))
        state["channelId"] = sub.get("channelId") or ""
    return state


def parse_playback_tracking(doc):
    tracking = at(doc, "playbackTracking") or {}
    return {"playback": at(tracking, "videostatsPlaybackUrl", "baseUrl") or "",
            "watchtime": at(tracking, "videostatsWatchtimeUrl", "baseUrl") or ""}


def parse_votes(doc):
    likes, dislikes = at(doc, "likes"), at(doc, "dislikes")
    if not isinstance(likes, int) or not isinstance(dislikes, int):
        raise ParseError("votes: no counts")
    return {"likes": likes, "dislikes": dislikes}


def parse_branding(doc):
    """DeArrow: its best title and thumbnail time, when they replace YouTube's (after Playtube's parseBranding)."""
    def trusted(entry):
        votes = at(entry, "votes")
        return bool(at(entry, "locked")) or (isinstance(votes, int) and votes >= 0)

    out = {"title": "", "thumbTime": None}
    for entry in at(doc, "titles") or []:
        if not trusted(entry):
            continue
        if not at(entry, "original"):
            out["title"] = (at(entry, "title") or "").replace(">", "")
        break
    for entry in at(doc, "thumbnails") or []:
        if not trusted(entry):
            continue
        if not at(entry, "original"):
            t = at(entry, "timestamp")
            out["thumbTime"] = t if isinstance(t, (int, float)) and 0 <= t < 1e7 else None
        break
    return out
