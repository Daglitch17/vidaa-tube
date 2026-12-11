"""Tests of the bridge against demo mode's pretend YouTube (no network). Run: python3 -m pytest bridge/tests"""

import json
import os
import sys
import threading
import urllib.error
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

import pytest  # noqa: E402

from vt import adblock, dash, innertube, parse, server  # noqa: E402
from vt import ytdlp  # noqa: E402
from vt.account import Account  # noqa: E402
from vt.mock import MockUpstream, AGE_GATED, LIVE, MUXED_ONLY, WEB_ONLY_PLAYLIST  # noqa: E402

MEDIA = os.path.join(os.path.dirname(os.path.dirname(HERE)), ".mock-media")


@pytest.fixture(scope="module")
def upstream():
    up = MockUpstream(MEDIA)
    assert up.media.ensure(), up.media.error
    return up


def fresh_yt(upstream):
    return innertube.InnerTube(upstream, log=lambda *_: None)


def test_strip_ads_removes_ad_items_and_counts():
    doc = {"contents": [
        {"richItemRenderer": {"content": {"adSlotRenderer": {"x": 1}}, "trackingParams": "t"}},
        {"richItemRenderer": {"content": {"videoRenderer": {"videoId": "abcdefghijk", "title": {"runs": []}}}}},
        {"searchPyvRenderer": {}},
        {"bannerPromoRenderer": {}, "other": {"keep": [1]}},
    ]}
    removed = adblock.strip_ads(doc)
    assert removed == 3
    assert len(doc["contents"]) == 2                      # the two items that held only an ad are gone
    assert "videoRenderer" in doc["contents"][0]["richItemRenderer"]["content"]
    assert doc["contents"][1] == {"other": {"keep": [1]}}


def test_count_video_ads():
    assert adblock.count_video_ads({"adPlacements": [1, 2], "playerAds": [1], "adSlots": []}) == 3


def test_search_parses_and_drops_ads(upstream):
    yt = fresh_yt(upstream)
    page = yt.search("robótica")
    kinds = [i["type"] for i in page["items"]]
    assert kinds[0] == "channel" and kinds.count("video") == 13
    assert [i["id"] for i in page["items"] if i.get("live")] == [LIVE]
    assert not any(i.get("short") for i in page["items"])  # the Shorts shelf stays out of a normal search
    assert page["cont"] == "mock-search-1"
    assert yt.stats.as_dict()["renderers"] >= 2
    more = yt.search("robótica", cont=page["cont"])
    assert len(more["items"]) == 12 and more["cont"] == "mock-search-2"


def test_channel_and_next(upstream):
    yt = fresh_yt(upstream)
    page = yt.channel("UCmockChannel00000000002")
    assert page["channel"]["title"] == "Canal Demo Música"
    assert page["channel"]["handle"] == "@demomusica"
    assert len(page["items"]) == 12 and page["cont"]
    nxt = yt.next("mockVid0003")
    assert len(nxt["related"]) == 10
    assert [c["start"] for c in nxt["chapters"]] == [0, 20, 45, 75]
    assert nxt["owner"]["id"].startswith("UC")


def test_player_falls_back_past_the_bot_check(upstream):
    yt = fresh_yt(upstream)
    chosen = yt.streams("mockVid0003", 1080, "avc1")
    assert chosen["client"] == "ANDROID_VR"                # VISIONOS was refused by the "bot check"
    assert chosen["mode"] == "dash"
    assert [f["height"] for f in chosen["video"]] == [720, 360]
    assert chosen["audio"]["itag"] == 140
    assert chosen["videoAds"] == 3
    assert yt._resting(innertube.VISIONOS)                # it rests 10 minutes, as in Playtube
    # a lower ceiling gives a shorter ladder
    assert [f["height"] for f in yt.streams("mockVid0003", 480, "avc1")["video"]] == [360]


def test_player_uses_the_360p_file_when_separate_streams_are_refused(upstream):
    chosen = fresh_yt(upstream).streams(MUXED_ONLY, 1080)
    assert chosen["mode"] == "muxed" and chosen["muxed"]["itag"] == 18


def test_age_gate(upstream):
    with pytest.raises(innertube.YTError) as err:
        fresh_yt(upstream).streams(AGE_GATED, 1080)
    assert err.value.kind == "age"


def test_mpd_has_the_index_ranges(upstream):
    yt = fresh_yt(upstream)
    chosen = yt.streams("mockVid0003", 1080, "avc1")
    mpd = dash.build_mpd("mockVid0003", chosen, lambda f: "/vp/mockVid0003/%d" % f["itag"])
    for fmt in chosen["video"] + [chosen["audio"]]:
        assert 'indexRange="%d-%d"' % fmt["index"] in mpd
        assert 'range="%d-%d"' % fmt["init"] in mpd
    assert 'mediaPresentationDuration="PT90.000S"' in mpd


def test_segments_and_suggestions(upstream):
    yt = fresh_yt(upstream)
    segs = yt.segments("mockVid0003")
    assert [s["category"] for s in segs] == ["sponsor", "selfpromo", "poi_highlight", "outro"]
    assert yt.segments("aaaaaaaaaaa") == []                # 404 = none
    assert yt.suggestions("bajo")[0] == "bajo música"


def test_parse_helpers():
    assert parse.parse_duration("1:02:03") == 3723
    assert parse.parse_duration("EN VIVO") == 0
    assert parse.text_of({"runs": [{"text": "a"}, {"text": "b"}]}) == "ab"
    assert parse.parse_visitor_data(")]}'" + json.dumps([[0, 0, [[[None] * 13 + ["V"]]]]])) == "V"
    assert innertube.expiry_of("https://x/videoplayback?expire=1700000000&itag=18") == 1700000000
    fmts = [parse.parse_format({"itag": 137, "url": "https://x", "mimeType": 'video/mp4; codecs="avc1.640028"',
                                "height": 1080, "fps": 30, "initRange": {"start": "0", "end": "9"},
                                "indexRange": {"start": "10", "end": "20"}}, False),
            parse.parse_format({"itag": 299, "url": "https://x", "mimeType": 'video/mp4; codecs="avc1.64002a"',
                                "height": 1080, "fps": 60, "initRange": {"start": "0", "end": "9"},
                                "indexRange": {"start": "10", "end": "20"}}, False),
            parse.parse_format({"itag": 140, "url": "https://x", "mimeType": 'audio/mp4; codecs="mp4a.40.2"',
                                "initRange": {"start": "0", "end": "9"}, "indexRange": {"start": "10", "end": "20"}},
                               False)]
    ladder, audio = innertube.pick_adaptive(fmts, 1080)
    assert [f["itag"] for f in ladder] == [137] and audio["itag"] == 140   # 30 fps preferred, as Playtube


def test_http_server_end_to_end(upstream, tmp_path):
    app = tmp_path / "app"
    app.mkdir()
    (app / "index.html").write_text("<!doctype html><title>t</title>")
    bridge = server.Bridge(upstream, str(app), quiet=True, mock=True)
    httpd = server.make_server(bridge, "127.0.0.1", 0)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    base = "http://127.0.0.1:%d" % port
    try:
        status = json.loads(opener.open(base + "/api/status").read())
        assert status["bridge"] and status["mock"]
        info = json.loads(opener.open(base + "/api/video?id=mockVid0007").read())
        assert info["dash"].startswith("/api/manifest/") and info["progressive"] == "/vp/mockVid0007/18"
        req = urllib.request.Request(base + "/vp/mockVid0007/136", headers={"Range": "bytes=0-99"})
        reply = opener.open(req)
        assert reply.status == 206 and len(reply.read()) == 100
        assert reply.headers["Access-Control-Allow-Origin"] == "*"
        assert opener.open(base + "/").read().startswith(b"<!doctype html>")
        # only addresses the bridge was given are fetched
        try:
            opener.open(base + "/vp/zzzzzzzzzzz/18")
            assert False, "expected 410"
        except urllib.error.HTTPError as err:
            assert err.code == 410
        # no way out of the app's folder
        try:
            opener.open(base + "/../../etc/passwd")
        except urllib.error.HTTPError as err:
            assert err.code in (400, 404)
    finally:
        httpd.shutdown()
        httpd.server_close()


# -- the account, playlists, Return YouTube Dislike, DeArrow, live streams ------------------------------------------


def signed_in(upstream, tmp_path):
    account = Account(upstream, str(tmp_path / "cuenta.json"), log=lambda *_: None)
    start = account.start()
    assert start["userCode"] == "VTD-MOCK" and start["url"].endswith("/activate") and start["interval"] == 2
    assert account.poll(lambda t: "x")["state"] == "pending"      # the code is not typed yet
    done = account.poll(fresh_yt(upstream).account_name)
    assert done == {"state": "done", "name": "Cuenta Demo"}
    return account


def test_sign_in_keeps_only_the_refresh_token_in_a_private_file(upstream, tmp_path):
    account = signed_in(upstream, tmp_path)
    path = tmp_path / "cuenta.json"
    assert oct(path.stat().st_mode & 0o777) == "0o600"
    assert json.loads(path.read_text()) == {"refresh_token": "mock-refresh", "name": "Cuenta Demo"}
    again = Account(upstream, str(path), log=lambda *_: None)          # the bridge started again
    assert again.status() == {"signedIn": True, "name": "Cuenta Demo"}
    assert again.access_token().startswith("mock-access-")           # renewed with the refresh token
    # a refused token is renewed once, and the call made again
    upstream.refuse_once = True
    yt = fresh_yt(upstream)
    assert again.with_token(lambda t: yt.account_name(t)) == "Cuenta Demo"
    account.sign_out()
    assert not path.exists() and not account.signed_in()
    with pytest.raises(innertube.YTError) as err:
        account.access_token()
    assert err.value.kind == "login"


def test_tv_home_subscriptions_and_lists(upstream, tmp_path):
    account = signed_in(upstream, tmp_path)
    yt = fresh_yt(upstream)
    home = account.with_token(lambda t: yt.account_feed("FEwhat_to_watch", t))
    assert [s["title"] for s in home["shelves"]] == ["Recomendados", "En vivo ahora", "Listas para ti", "Música"]
    assert home["shelves"][1]["items"][0]["live"] and home["shelves"][1]["items"][0]["id"] == LIVE
    assert {i["type"] for i in home["shelves"][2]["items"]} == {"playlist"}
    subs = account.with_token(lambda t: yt.account_feed("FEsubscriptions", t))
    assert len(subs["items"]) == 12 and subs["cont"] == "mock-tv-FEsubscriptions-1"
    more = account.with_token(lambda t: yt.account_feed("FEsubscriptions", t, subs["cont"]))
    assert len(more["items"]) == 12 and more["cont"] == "mock-tv-FEsubscriptions-2"
    history = account.with_token(lambda t: yt.account_feed("FEhistory", t))
    assert history["items"][0]["watched"] == 20
    lists = account.with_token(lambda t: yt.account_feed("FEplaylist_aggregation", t))
    assert [i["id"] for i in lists["items"]][:2] == ["WL", "LL"]
    wl = account.with_token(lambda t: yt.playlist("WL", t))
    assert wl["playlist"]["title"] == "Ver más tarde" and len(wl["items"]) == 5


def test_public_playlists_without_an_account(upstream):
    yt = fresh_yt(upstream)
    page = yt.playlist("PLmockList0002")
    assert page["playlist"]["title"] == "Bajo y batería" and len(page["items"]) == 6
    web = yt.playlist(WEB_ONLY_PLAYLIST)                              # the TV client gave nothing: the web page
    assert web["playlist"]["title"] == "Lista pública (web)" and len(web["items"]) == 5
    assert web["items"][0]["channelId"].startswith("UC") and web["items"][0]["duration"] == 90
    chan = yt.channel("UCmockChannel00000000001", "playlists")
    assert [i["type"] for i in chan["items"]] == ["playlist"] * 4
    assert chan["items"][0]["count"] == "8 videos"


def test_like_dislike_and_subscribe(upstream, tmp_path):
    account = signed_in(upstream, tmp_path)
    yt = fresh_yt(upstream)
    state = account.with_token(lambda t: yt.video_state("mockVid0004", t))
    assert state["rating"] == "none" and state["subscribed"] is False and state["channelId"].startswith("UC")
    account.with_token(lambda t: yt.rate("mockVid0004", "like", t))
    assert account.with_token(lambda t: yt.video_state("mockVid0004", t))["rating"] == "like"
    account.with_token(lambda t: yt.rate("mockVid0004", "dislike", t))
    assert upstream.ratings["mockVid0004"] == "DISLIKE"
    account.with_token(lambda t: yt.rate("mockVid0004", "none", t))
    assert upstream.ratings["mockVid0004"] == "INDIFFERENT"
    account.with_token(lambda t: yt.set_subscribed(state["channelId"], True, t))
    assert account.with_token(lambda t: yt.video_state("mockVid0004", t))["subscribed"] is True
    account.with_token(lambda t: yt.set_subscribed(state["channelId"], False, t))
    assert state["channelId"] not in upstream.subscribed


def test_votes_and_dearrow(upstream):
    yt = fresh_yt(upstream)
    assert yt.votes("mockVid0002") == {"likes": 1274, "dislikes": 46}
    assert yt.branding("mockVid0003") == {"title": "Lo que de verdad pasa en el video #3", "thumbTime": 42.5}
    assert yt.branding("mockVid0004") == {"title": "", "thumbTime": None}
    # Playtube's rules: the first trusted entry decides; "original" keeps YouTube's; ">" is removed
    assert parse.parse_branding({"titles": [{"title": "a > b", "votes": 0, "original": False}],
                                 "thumbnails": [{"timestamp": 3, "votes": -1}, {"original": True, "votes": 2}]}) == \
        {"title": "a  b", "thumbTime": None}
    assert parse.parse_branding({"titles": [{"title": "x", "votes": -1}, {"title": "y", "original": True,
                                                                         "locked": True}]})["title"] == ""


def test_reports_go_only_to_youtube(upstream):
    with pytest.raises(innertube.YTError):
        fresh_yt(upstream).report("https://example.com/api/stats/playback?x=1", "mock-access-1")


@pytest.fixture
def served(tmp_path):
    up = MockUpstream(MEDIA)
    assert up.media.ensure(), up.media.error
    app = tmp_path / "app"
    app.mkdir()
    (app / "index.html").write_text("<!doctype html><title>t</title>")
    bridge = server.Bridge(up, str(app), quiet=True, mock=True, account_path=str(tmp_path / "cuenta.json"))
    httpd = server.make_server(bridge, "127.0.0.1", 0)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    base = "http://127.0.0.1:%d" % httpd.server_address[1]

    def call(path, method="GET"):
        req = urllib.request.Request(base + path, data=b"" if method == "POST" else None, method=method)
        reply = opener.open(req)
        body = reply.read()
        return json.loads(body) if "json" in (reply.headers.get("Content-Type") or "") else body

    call.base = base
    yield call, up
    httpd.shutdown()
    httpd.server_close()


def test_account_endpoints_and_watch_reports(served):
    call, up = served
    try:
        call("/api/feed/account?id=FEsubscriptions")
        assert False, "expected 401"
    except urllib.error.HTTPError as err:
        assert err.code == 401 and json.loads(err.read())["error"]["kind"] == "login"
    assert call("/api/account/start", "POST")["userCode"] == "VTD-MOCK"
    assert call("/api/account/poll")["state"] == "pending"
    assert call("/api/account/poll") == {"state": "done", "name": "Cuenta Demo"}
    assert call("/api/account") == {"signedIn": True, "name": "Cuenta Demo"}
    assert len(call("/api/feed/account?id=FEwhat_to_watch")["shelves"]) == 4
    assert call("/api/playlist?id=PLmockList0001")["playlist"]["title"] == "Mi lista de robótica"
    assert call("/api/rate?id=mockVid0005&r=like", "POST") == {"rating": "like"}
    assert call("/api/state?id=mockVid0005")["rating"] == "like"
    assert call("/api/watchlater?id=mockVid0006", "POST") == {"saved": True} and up.watch_later == ["mockVid0006"]
    assert call("/api/votes?id=mockVid0002")["dislikes"] == 46
    assert call("/api/branding?ids=mockVid0003,mockVid0004,bad") == {
        "mockVid0003": {"title": "Lo que de verdad pasa en el video #3", "thumbTime": 42.5}}
    # your history: the start, then the part watched, both to YouTube's reporting service with the token
    assert call("/api/watch?id=mockVid0005&cpn=abcdEFGH12345678&event=start&t=0", "POST") == {"sent": True}
    assert call("/api/watch?id=mockVid0005&cpn=abcdEFGH12345678&st=0&et=12.5", "POST") == {"sent": True}
    (p1, q1, a1), (p2, q2, a2) = up.reports
    assert p1 == "/api/stats/playback" and q1["cpn"] == ["abcdEFGH12345678"] and a1.startswith("Bearer mock-access-")
    assert p2 == "/api/stats/watchtime" and q2["st"] == ["0.000"] and q2["et"] == ["12.500"] and q2["docid"] == ["mockVid0005"]
    assert call("/api/account/signout", "POST")["signedIn"] is False


def test_live_stream_through_the_bridge(served):
    call, up = served
    info = call("/api/video?id=" + LIVE)
    assert info["live"] and info["hls"].startswith("/api/hls/%s.m3u8" % LIVE) and not info["dash"]
    master = call(info["hls"]).decode()
    variant = [l for l in master.splitlines() if l and not l.startswith("#")]
    assert len(variant) == 1 and variant[0].startswith("/hlsp/%s?u=" % LIVE)
    media = call(variant[0]).decode()
    assert "#EXT-X-MEDIA-SEQUENCE:" in media and "#EXT-X-ENDLIST" not in media
    segs = [l for l in media.splitlines() if l and not l.startswith("#")]
    assert len(segs) >= 2 and all(s.startswith("/hlsp/") for s in segs)
    data = call(segs[-1])
    assert data[:1] == b"\x47"                                        # an MPEG-TS packet
    try:
        call("/hlsp/%s?u=%s" % (LIVE, urllib.parse.quote("https://example.com/x.ts", safe="")))
        assert False, "expected 400"
    except urllib.error.HTTPError as err:
        assert err.code == 400


# -- yt-dlp, when YouTube refuses the bridge's own clients -------------------------------------------------------


def fake_info(upstream, vid="mockVid0003"):
    """What yt-dlp's extract_info gives, with addresses of the pretend googlevideo."""
    def url(itag):
        return "https://rr1---sn-mock.googlevideo.com/videoplayback?id=%s&itag=%d&clen=%d" % (
            vid, itag, upstream.media.info[itag]["size"])
    ua = {"User-Agent": "Mozilla/5.0 (Macintosh) Safari/605.1.15", "Accept": "*/*"}
    fmts = [
        {"format_id": "18", "url": url(18), "protocol": "https", "ext": "mp4", "vcodec": "avc1.42001E",
         "acodec": "mp4a.40.2", "height": 360, "width": 640, "http_headers": ua},
        {"format_id": "134", "url": url(134), "protocol": "https", "ext": "mp4", "vcodec": "avc1.4d401e",
         "acodec": "none", "height": 360, "width": 640, "fps": 24, "tbr": 400, "http_headers": ua},
        {"format_id": "136", "url": url(136), "protocol": "https", "ext": "mp4", "vcodec": "avc1.64001f",
         "acodec": "none", "height": 720, "width": 1280, "fps": 24, "tbr": 900, "http_headers": ua},
        {"format_id": "140-drc", "url": url(140), "protocol": "https", "ext": "m4a", "vcodec": "none",
         "acodec": "mp4a.40.2", "abr": 129, "http_headers": ua},
        {"format_id": "140", "url": url(140), "protocol": "https", "ext": "m4a", "vcodec": "none",
         "acodec": "mp4a.40.2", "abr": 129, "asr": 44100, "audio_channels": 2, "http_headers": ua},
        {"format_id": "248", "url": url(136), "protocol": "https", "ext": "webm", "vcodec": "vp9",
         "acodec": "none", "height": 1080, "http_headers": ua},
        {"format_id": "96", "url": "https://manifest.googlevideo.com/x.m3u8", "protocol": "m3u8_native",
         "manifest_url": "https://manifest.googlevideo.com/api/manifest/hls_variant/x/index.m3u8",
         "ext": "mp4", "height": 1080, "http_headers": ua},
    ]
    return {"id": vid, "title": "Título", "channel": "Canal", "channel_id": "UCx", "duration": 90,
            "is_live": False, "language": "es", "formats": fmts,
            "subtitles": {"es": [{"ext": "json3", "url": "https://x/j"}, {"ext": "vtt", "url": "https://x/v",
                                                                         "name": "Español"}]},
            "automatic_captions": {"en": [{"ext": "vtt", "url": "https://x/en"}],
                                   "fr": [{"ext": "vtt", "url": "https://x/fr"}]}}


class FakeYtDlp(ytdlp.YtDlp):
    def __init__(self, upstream, info=None, error=None):
        ytdlp.YtDlp.__init__(self, upstream, log=lambda *_: None)
        self.calls, self._info, self._error = 0, info, error

    def info(self, video_id):
        self.calls += 1
        if self._error:
            raise self._error
        return self._info


def test_mp4_ranges_from_the_first_bytes(upstream):
    entry = upstream.media.info[136]
    with open(entry["path"], "rb") as fh:
        head = fh.read(16384)
    init, index, more = ytdlp.mp4_ranges(head)
    assert (init, index) == (entry["init"], entry["index"]) and more == 0
    assert ytdlp.mp4_ranges(head[:entry["init"][1] - 10])[2] > 0       # needs more bytes


def test_ytdlp_formats_become_dash_streams(upstream):
    chosen = FakeYtDlp(upstream).from_info(fake_info(upstream), 1080)
    assert chosen["mode"] == "dash" and chosen["client"] == "yt-dlp"
    assert [f["height"] for f in chosen["video"]] == [720, 360]           # H.264 only: the VP9 1080p is left out
    assert chosen["audio"]["itag"] == 140 and chosen["muxed"]["itag"] == 18
    assert chosen["video"][0]["index"] == upstream.media.info[136]["index"]
    assert chosen["video"][0]["ua"].startswith("Mozilla/5.0 (Macintosh)")
    caps = chosen["reply"]["captions"]
    assert [(c["lang"], c["auto"]) for c in caps] == [("es", False), ("en", True)]
    mpd = dash.build_mpd("mockVid0003", chosen, lambda f: "/vp/mockVid0003/%d" % f["itag"])
    assert 'indexRange="%d-%d"' % upstream.media.info[134]["index"] in mpd


def test_bot_check_everywhere_goes_to_ytdlp(upstream, monkeypatch):
    # the fake stands in for yt-dlp: the test does not need it installed (GitHub's runners do not have it)
    monkeypatch.setattr(ytdlp, "available", lambda: True)
    upstream.bot_all = True
    try:
        yt = fresh_yt(upstream)
        yt.ytdlp = FakeYtDlp(upstream, fake_info(upstream, "mockVid0009"))
        chosen = yt.streams("mockVid0009", 1080, "avc1")
        assert chosen["client"] == "yt-dlp" and chosen["mode"] == "dash"
        fmt, ua = yt.stream_format("mockVid0009", 136)
        assert fmt["headers"]["User-Agent"] == ua
        # every client of ours is resting now: the next video goes straight to yt-dlp
        before = len(upstream.calls)
        yt.streams("mockVid0011", 1080, "avc1")
        assert not [c for c in upstream.calls[before:] if c[1].endswith("/youtubei/v1/player")]
        # without yt-dlp the refusal says what to do
        bare = fresh_yt(upstream)
        with pytest.raises(innertube.YTError) as err:
            bare.streams("mockVid0012", 1080, "avc1")
        assert err.value.kind == "blocked" and "yt-dlp" in err.value.message and "unas horas" in err.value.message
        # yt-dlp refused too: the advice is the browser's cookies
        both = fresh_yt(upstream)
        both.ytdlp = FakeYtDlp(upstream, error=innertube.YTError("blocked", "Sign in to confirm you're not a bot"))
        with pytest.raises(innertube.YTError) as err:
            both.streams("mockVid0013", 1080, "avc1")
        assert err.value.kind == "blocked" and "--cookies-navegador" in err.value.message
    finally:
        upstream.bot_all = False


def test_ytdlp_not_asked_when_the_bridge_clients_work(upstream):
    yt = fresh_yt(upstream)
    yt.ytdlp = FakeYtDlp(upstream, fake_info(upstream))
    assert yt.streams("mockVid0014", 1080, "avc1")["client"] == "ANDROID_VR" and yt.ytdlp.calls == 0


def test_a_tv_that_hangs_up_leaves_no_traceback(upstream, tmp_path, capsys):
    """The TV drops keep-alive connections and segments it no longer wants: no "Exception occurred..." in the
    terminal (reported on Python 3.14)."""
    import socket
    import struct
    import time
    app = tmp_path / "app"
    app.mkdir()
    (app / "index.html").write_text("<!doctype html><title>t</title>")
    bridge = server.Bridge(upstream, str(app), quiet=True, mock=True)
    httpd = server.make_server(bridge, "127.0.0.1", 0)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    try:
        for _ in range(3):
            sock = socket.create_connection(httpd.server_address)
            sock.sendall(b"GET /api/status HTTP/1.1\r\nHost: x\r\n\r\n")
            sock.recv(64)
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))  # a reset, not a close
            sock.close()
        time.sleep(0.5)
    finally:
        httpd.shutdown()
        httpd.server_close()
    err = capsys.readouterr().err
    assert "Traceback" not in err and "ConnectionResetError" not in err


def test_seek_previews(upstream, tmp_path):
    spec = ("https://i.ytimg.com/sb/abcdefghijk/storyboard3_L$L/$N.jpg?sqp=x|48#27#100#10#10#0#default#rs$A|"
            "80#45#100#10#10#2000#M$M#rs$B|160#90#100#5#5#2000#M$M#rs$C|400#225#100#3#3#2000#M$M#rs$D")
    sb = parse.parse_storyboard(spec, 200)
    assert (sb["width"], sb["cols"], sb["rows"], sb["interval"]) == (160, 5, 5, 2000)   # 400 wide is too large
    assert len(sb["sheets"]) == 4 and sb["sheets"][1] == \
        "https://i.ytimg.com/sb/abcdefghijk/storyboard3_L2/M1.jpg?sqp=x&sigh=rs$C"
    assert parse.parse_storyboard("http://x|1#1#1#1#1#0#a", 10) is None and parse.parse_storyboard(None, 10) is None
    assert parse.parse_storyboard(spec.split("|")[0] + "|48#27#100#10#10#0#default#rs$A", 0) is None  # no duration
    chosen = fresh_yt(upstream).streams("mockVid0003", 1080)
    mock_sb = chosen["reply"]["storyboard"]
    assert mock_sb["count"] == 45 and len(mock_sb["sheets"]) == 2 and mock_sb["width"] == 160


def test_language_and_country_per_request(upstream, tmp_path):
    """Ajustes › Idioma and País: each request asks YouTube in its own language, and the caches keep them apart."""
    seen = []
    real = upstream.request

    def spy(method, url, headers=None, body=None, **kw):
        if body and "youtubei" in url:
            seen.append(json.loads(body)["context"]["client"])
        return real(method, url, headers, body, **kw)

    upstream.request = spy
    bridge = server.Bridge(upstream, str(tmp_path), quiet=True, mock=True)
    httpd = server.make_server(bridge, "127.0.0.1", 0)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    base = "http://127.0.0.1:%d" % httpd.server_address[1]
    try:
        def call(path):
            return json.loads(opener.open(base + path, timeout=30).read())
        call("/api/search?q=robots&hl=en&gl=US")
        assert (seen[-1]["hl"], seen[-1]["gl"]) == ("en", "US")
        n = len(seen)
        call("/api/search?q=robots&hl=pt-BR&gl=BR")        # not the English answer from the cache
        assert len(seen) > n and (seen[-1]["hl"], seen[-1]["gl"]) == ("pt-BR", "BR")
        call("/api/search?q=robots&hl=x;rm&gl=usa")         # not a language: the bridge's own
        assert (seen[-1]["hl"], seen[-1]["gl"]) == ("es", "MX")
        info = call("/api/video?id=mockVid0001&hl=fr&gl=FR")
        assert "hl=fr&gl=FR" in info["dash"] and all("hl=fr" in c["url"] for c in info["captions"])
    finally:
        upstream.request = real
        httpd.shutdown()


def test_audio_track_in_the_chosen_language():
    def audio(track_id, default):             # dubbed tracks share itag 140; their audioTrack tells them apart
        return parse.parse_format({"itag": 140, "url": "https://x", "mimeType": 'audio/mp4; codecs="mp4a.40.2"',
                                "bitrate": 128000, "initRange": {"start": "0", "end": "9"},
                                "indexRange": {"start": "10", "end": "20"},
                                "audioTrack": {"id": track_id, "displayName": track_id, "audioIsDefault": default}},
                                  False)
    fmts = [audio("en.4", True), audio("es-419.3", False), audio("pt-BR.3", False)]
    track = lambda lang: innertube.pick_adaptive(fmts, 1080, lang=lang)[1]["audioTrackId"]
    assert track("es-419") == "es-419.3" and track("pt-PT") == "pt-BR.3"
    assert track("ja") == "en.4" and track("") == "en.4"          # no Japanese track: the original one


def test_each_profile_has_its_own_account(served, tmp_path):
    """Ajustes › Perfiles: each profile of the TV signs in to its own YouTube account on the bridge."""
    call, up = served
    assert call("/api/account/start?profile=p2", "POST")["userCode"] == "VTD-MOCK"
    call("/api/account/poll?profile=p2")
    assert call("/api/account/poll?profile=p2")["state"] == "done"
    assert call("/api/account?profile=p2")["signedIn"] is True
    assert call("/api/account")["signedIn"] is False                       # the first profile is still signed out
    assert call("/api/account?profile=main")["signedIn"] is False
    assert (tmp_path / "cuenta-p2.json").exists() and not (tmp_path / "cuenta.json").exists()
    assert call("/api/account?profile=../x")["signedIn"] is False           # not a profile: the first one
    assert call("/api/account/signout?profile=p2", "POST")["signedIn"] is False


def test_parse_what_a_phone_shares():
    from vt.inbox import parse_shared
    assert parse_shared("https://youtu.be/dQw4w9WgXcQ?si=abc") == {"kind": "video", "id": "dQw4w9WgXcQ", "t": 0, "list": ""}
    assert parse_shared("Mira esto https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s") == {
        "kind": "video", "id": "dQw4w9WgXcQ", "t": 90, "list": ""}
    assert parse_shared("https://m.youtube.com/shorts/dQw4w9WgXcQ")["id"] == "dQw4w9WgXcQ"
    assert parse_shared("https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabc123")["list"] == "PLabc123"
    assert parse_shared("https://www.youtube.com/playlist?list=PLabc123") == {"kind": "playlist", "id": "PLabc123"}
    assert parse_shared("https://www.youtube.com/channel/UCuAXFkgsw1L7xaCfnd5JJOw") == {
        "kind": "channel", "id": "UCuAXFkgsw1L7xaCfnd5JJOw"}
    assert parse_shared("https://www.youtube.com/@Veritasium") == {"kind": "search", "q": "@Veritasium"}
    assert parse_shared("  música para programar ") == {"kind": "search", "q": "música para programar"}
    assert parse_shared("") is None
    with pytest.raises(ValueError):
        parse_shared("https://example.com/watch?v=dQw4w9WgXcQ")


def served_base(call):
    return call.base


def test_send_from_a_phone_to_the_tv(served):
    """/enviar: the phone's page; /api/send leaves it in the inbox; the TV waiting on /api/inbox gets it at once."""
    call, up = served
    page = call("/enviar").decode()
    assert "Mandar a la TV" in page and "/enviar.webmanifest" in page
    manifest = call("/enviar.webmanifest")                      # served as JSON
    assert manifest["share_target"]["action"] == "/enviar" and manifest["scope"] == "/enviar"
    assert b"serviceWorker" not in call("/enviar-sw.js") and b"fetch" in call("/enviar-sw.js")

    seq = call("/api/inbox?tv=tvA1&since=-1")["seq"]           # a TV that just opened: nothing old
    got = {}

    def tv():
        got.update(call("/api/inbox?tv=tvA1&since=%d" % seq))  # waits for the phone

    waiting = threading.Thread(target=tv)
    waiting.start()
    import time as _time
    _time.sleep(0.3)
    req = urllib.request.Request(served_base(call) + "/api/send", method="POST",
                                 data=json.dumps({"text": "https://youtu.be/mockVid0003?t=42"}).encode(),
                                 headers={"Content-Type": "application/json"})
    sent = json.loads(urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req).read())
    assert sent["ok"] and sent["tvs"] == 1 and sent["item"]["kind"] == "video"
    waiting.join(10)
    assert got["items"] and got["items"][0]["id"] == "mockVid0003" and got["items"][0]["t"] == 42
    try:
        call("/api/send?text=https://example.com/x", "POST")
        assert False, "expected 400"
    except urllib.error.HTTPError as err:
        assert err.code == 400
