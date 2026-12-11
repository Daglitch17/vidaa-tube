"""Sending to the TV from a phone: the phone's page (/enviar) leaves a YouTube link or a search here, and the TVs
waiting on /api/inbox get it at once (a long poll: the TV asks, the bridge answers when something arrives)."""

import re
import threading
import time
import urllib.parse

HOSTS = ("youtube.com", "youtu.be", "youtube-nocookie.com")
VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")
LIST_ID = re.compile(r"^[A-Za-z0-9_-]{2,64}$")
CHANNEL_ID = re.compile(r"^UC[A-Za-z0-9_-]{22}$")
URL = re.compile(r"https?://[^\s<>\"']+", re.I)


def _seconds(value):
    """YouTube's t= and start=: 90, 90s, 1m30s, 1h2m3s."""
    value = (value or "").strip().lower()
    if value.isdigit():
        return int(value)
    m = re.match(r"^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$", value)
    if not m or not any(m.groups()):
        return 0
    h, mi, s = (int(x or 0) for x in m.groups())
    return h * 3600 + mi * 60 + s


def parse_shared(text):
    """What a phone shared (a link of the YouTube app or the browser, maybe with its title) -> what the TV opens:
    {"kind": "video", "id", "t", "list"}, {"kind": "playlist", "id"}, {"kind": "channel", "id"} or
    {"kind": "search", "q"}. None when there is nothing; ValueError when it is a link but not one of YouTube."""
    text = (text or "").strip()
    if not text:
        return None
    links = URL.findall(text)
    if not links:
        return {"kind": "search", "q": text[:200]}
    for link in links:
        url = urllib.parse.urlparse(link.rstrip(".,;)"))
        host = (url.hostname or "").lower()
        if not any(host == h or host.endswith("." + h) for h in HOSTS):
            continue
        query = urllib.parse.parse_qs(url.query)
        first = lambda name: (query.get(name) or [""])[0]
        parts = [p for p in url.path.split("/") if p]
        vid = ""
        if host.endswith("youtu.be") and parts:
            vid = parts[0]
        elif first("v"):
            vid = first("v")
        elif len(parts) >= 2 and parts[0] in ("shorts", "live", "embed", "v", "e"):
            vid = parts[1]
        start = _seconds(first("t") or first("start"))
        plist = first("list")
        if VIDEO_ID.match(vid):
            return {"kind": "video", "id": vid, "t": start, "list": plist if LIST_ID.match(plist) else ""}
        if LIST_ID.match(plist):
            return {"kind": "playlist", "id": plist}
        if len(parts) >= 2 and parts[0] == "channel" and CHANNEL_ID.match(parts[1]):
            return {"kind": "channel", "id": parts[1]}
        if parts and parts[0].startswith("@"):
            return {"kind": "search", "q": urllib.parse.unquote(parts[0])}
        if first("search_query"):
            return {"kind": "search", "q": first("search_query")[:200]}
    raise ValueError("no es un link de YouTube")


class Inbox(object):
    """The last things sent, numbered; each TV asks for the ones after the last it saw."""

    KEEP = 60          # seconds a message waits for a TV that is reconnecting
    SEEN = 75          # a TV that asked within this many seconds counts as listening

    def __init__(self):
        self.cond = threading.Condition()
        self.seq = 0
        self.items = []          # [(seq, time, item)]
        self.tvs = {}            # tv id -> last time it asked

    def send(self, item):
        with self.cond:
            self.seq += 1
            now = time.time()
            self.items = [x for x in self.items if now - x[1] < self.KEEP][-20:]
            self.items.append((self.seq, now, dict(item, seq=self.seq)))
            self.cond.notify_all()
            return self.seq

    def listening(self):
        now = time.time()
        with self.cond:
            self.tvs = {k: v for k, v in self.tvs.items() if now - v < self.SEEN}
            return len(self.tvs)

    def wait(self, tv, since, timeout=25):
        """Messages after `since` (as soon as there is one, or [] after `timeout`). since < 0: none, only the
        current number, so a TV that just opened does not replay what was sent before."""
        end = time.time() + timeout
        with self.cond:
            self.tvs[tv] = time.time()
            if since < 0:
                return {"seq": self.seq, "items": []}
            while True:
                fresh = [x[2] for x in self.items if x[0] > since and time.time() - x[1] < self.KEEP]
                left = end - time.time()
                if fresh or left <= 0:
                    self.tvs[tv] = time.time()
                    return {"seq": self.seq, "items": fresh}
                self.cond.wait(left)
