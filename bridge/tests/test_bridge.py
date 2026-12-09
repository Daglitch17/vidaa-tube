"""Tests of the bridge against demo mode's pretend YouTube (no network). Run: python3 -m pytest bridge/tests"""

import json
import os
import sys
import threading
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

import pytest  # noqa: E402

from vt import adblock, dash, innertube, parse, server  # noqa: E402
from vt.mock import MockUpstream, AGE_GATED, MUXED_ONLY  # noqa: E402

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
    assert kinds[0] == "channel" and kinds.count("video") == 12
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
