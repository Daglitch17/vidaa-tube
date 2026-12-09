"""The injector's pieces that do not need a TV: the script it sends and the addresses it uses."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

import inyector  # noqa: E402


class Args(object):
    sin_sponsorblock = False
    saltar = ["sponsor", "intro"]
    silencio = True
    sb_api = ""


def test_the_script_carries_its_settings():
    code = inyector.build_script(Args())
    assert code.startswith('window.__vtConfig = {"sponsorblock": true, "categories": ["sponsor", "intro"], "quiet": true};')
    assert "adPlacements" in code and "tvMastheadRenderer" in code


def test_the_tv_is_reached_by_the_address_we_know():
    target = {"webSocketDebuggerUrl": "ws://localhost:9222/devtools/page/ABC"}
    assert inyector.socket_url(target, "192.168.1.84", 9226) == "ws://192.168.1.84:9226/devtools/page/ABC"
    assert inyector.socket_url({}, "192.168.1.84", 9222) is None


def test_only_youtube_tv_pages():
    import re
    pattern = re.compile(inyector.YOUTUBE_TV)
    assert pattern.search("https://www.youtube.com/tv#/watch?v=abc")
    assert pattern.search("https://youtube.com/tv")
    assert not pattern.search("https://www.youtube.com/watch?v=abc")
    assert not pattern.search("https://example.com/?u=https://www.youtube.com/tv")
