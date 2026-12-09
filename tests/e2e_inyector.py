"""The injector against a real Chromium DevTools port, as the TV's: a stand-in for YouTube's TV app answers with
video ads, an ad on the home screen and in a shelf, and a sponsor segment; the injector has to remove the ads,
skip the segment, and keep doing it after the page reloads.

  python3 tests/e2e_inyector.py            (needs Chrome and ffmpeg)
"""
import argparse
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, "bridge"))
import inyector  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--chrome", default="/usr/bin/google-chrome")
ARGS = ap.parse_args()
OUT = os.path.join(HERE, "out")
os.makedirs(OUT, exist_ok=True)
failures = []


def check(cond, what):
    print(("OK   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


WORK = tempfile.mkdtemp(prefix="vt-iny-")
VIDEO = os.path.join(WORK, "v.mp4")
subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=320x180:rate=25", "-t", "30",
                "-pix_fmt", "yuv420p", "-c:v", "libx264", "-movflags", "+faststart", VIDEO], check=True)

PAGE = """<!doctype html><html><head><title>YouTube (prueba)</title></head><body style="background:#111;color:#eee">
<h1>YouTube para TV (prueba)</h1><video src="/media/v.mp4" muted autoplay style="width:640px"></video>
<script>
  window.results = {};
  function get(url, key) {
    var x = new XMLHttpRequest(); x.open('GET', url);
    x.onload = function () { window.results[key] = JSON.parse(x.responseText); }; x.send();
  }
  window.run = function () {
    window.results = {};
    get('/api/player', 'player'); get('/api/browse', 'browse');
    fetch('/api/next').then(function (r) { return r.json(); }).then(function (r) { window.results.next = r; });
  };
  window.run();
</script></body></html>"""

PLAYER = {"playabilityStatus": {"status": "OK"}, "videoDetails": {"videoId": "abcdefghijk"},
          "adPlacements": [{"adPlacementRenderer": {}}, {"adPlacementRenderer": {}}],
          "playerAds": [{"playerLegacyDesktopWatchAdsRenderer": {}}], "adSlots": [{"adSlotRenderer": {}}],
          "streamingData": {"adaptiveFormats": []}}
BROWSE = {"contents": {"tvBrowseRenderer": {"content": {"tvSurfaceContentRenderer": {"content": {
    "sectionListRenderer": {"contents": [
        {"tvMastheadRenderer": {"title": "Anuncio grande"}},
        {"shelfRenderer": {"title": "Recomendados", "content": {"horizontalListRenderer": {"items": [
            {"tileRenderer": {"title": "Video 1"}},
            {"adSlotRenderer": {"title": "Anuncio"}},
            {"tileRenderer": {"title": "Video 2"}}]}}}}]}}}}}}}
NEXT = {"contents": [{"compactVideoRenderer": {"videoId": "x"}},
                     {"promotedSparklesWebRenderer": {"title": "Compra esto"}}]}
SEGMENTS = [{"segment": [2.0, 6.0], "category": "sponsor", "actionType": "skip", "UUID": "u1"}]


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, body, kind="application/json"):
        data = body if isinstance(body, bytes) else body.encode()
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/tv":
            self.send(PAGE, "text/html; charset=utf-8")
        elif path == "/api/player":
            self.send(json.dumps(PLAYER))
        elif path == "/api/browse":
            self.send(json.dumps(BROWSE))
        elif path == "/api/next":
            self.send(json.dumps(NEXT))
        elif path == "/sb/api/skipSegments":
            self.send(json.dumps(SEGMENTS))
        elif path == "/media/v.mp4":
            with open(VIDEO, "rb") as f:
                data = f.read()
            m = re.match(r"bytes=(\d+)-(\d*)", self.headers.get("Range", ""))
            if not m:                                    # the video needs ranges to be seekable
                self.send(data, "video/mp4")
                return
            start = int(m.group(1))
            end = int(m.group(2)) if m.group(2) else len(data) - 1
            self.send_response(206)
            self.send_header("Content-Type", "video/mp4")
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Range", "bytes %d-%d/%d" % (start, end, len(data)))
            self.send_header("Content-Length", str(end - start + 1))
            self.end_headers()
            self.wfile.write(data[start:end + 1])
        else:
            self.send_error(404)


site = ThreadingHTTPServer(("127.0.0.1", free_port()), Handler)
threading.Thread(target=site.serve_forever, daemon=True).start()
SITE = "http://127.0.0.1:%d" % site.server_address[1]
DEBUG = free_port()
chrome = subprocess.Popen([ARGS.chrome, "--headless=new", "--remote-debugging-port=%d" % DEBUG, "--no-proxy-server",
                           "--autoplay-policy=no-user-gesture-required", "--user-data-dir=" + os.path.join(WORK, "p"),
                           "--window-size=1280,720", SITE + "/tv#/watch?v=abcdefghijk"],
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
injector = None
try:
    for _ in range(50):
        if inyector.is_debug_port("127.0.0.1", DEBUG):
            break
        time.sleep(0.2)
    time.sleep(1.5)
    page = [t for t in inyector.http_json("127.0.0.1", DEBUG, "/json") if t.get("type") == "page"][0]
    me = inyector.DevTools(inyector.socket_url(page, "127.0.0.1", DEBUG))
    check(me.evaluate("!!(window.results.player && window.results.player.adPlacements)"),
          "sin VidaaTube, la página recibe anuncios (la prueba sirve)")

    base = [sys.executable, os.path.join(ROOT, "bridge", "inyector.py"), "127.0.0.1", "--puerto", str(DEBUG),
            "--patron", "^" + SITE + "/tv", "--sb-api", SITE + "/sb"]
    diag = subprocess.run(base + ["--diagnostico"], capture_output=True, text=True, timeout=60).stdout
    check("JavaScript desde aquí: funciona" in diag and "Todo listo para inyectar" in diag, "el diagnóstico ve la página")

    injector = subprocess.Popen(base, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    deadline = time.time() + 20
    while time.time() < deadline:
        try:
            if me.evaluate("!!(window.__vt && window.results.player && window.results.browse && window.results.next)"):
                break
        except Exception:
            pass
        time.sleep(0.3)
    time.sleep(0.5)
    r = me.evaluate("JSON.stringify(window.results)")
    res = json.loads(r) if r else {}
    player = res.get("player", {})
    check(player and not any(k in player for k in ("adPlacements", "playerAds", "adSlots")) and "streamingData" in player,
          "el reproductor ya no recibe anuncios de video")
    shelf = res.get("browse", {}).get("contents", {}).get("tvBrowseRenderer", {}).get("content", {}) \
        .get("tvSurfaceContentRenderer", {}).get("content", {}).get("sectionListRenderer", {}).get("contents", [])
    check(len(shelf) == 1 and "shelfRenderer" in shelf[0], "sin el anuncio grande del inicio")
    items = shelf[0]["shelfRenderer"]["content"]["horizontalListRenderer"]["items"] if shelf else []
    check([list(i)[0] for i in items] == ["tileRenderer", "tileRenderer"], "sin el anuncio en la fila de videos")
    check(res.get("next", {}).get("contents") == [{"compactVideoRenderer": {"videoId": "x"}}],
          "sin el anuncio en las respuestas por fetch()")
    check(me.evaluate("window.__vt.ads") >= 7, "cuenta los anuncios quitados (%s)" % me.evaluate("window.__vt.ads"))

    # SponsorBlock: playing from 0, the 2-6 s segment is skipped
    me.evaluate("var v = document.querySelector('video'); v.currentTime = 0.5; v.play(); 1")
    deadline = time.time() + 12
    while time.time() < deadline and not me.evaluate("window.__vt.skipped"):
        time.sleep(0.3)
    t = me.evaluate("document.querySelector('video').currentTime")
    check(me.evaluate("window.__vt.skipped") == 1 and t >= 6, "SponsorBlock salta el patrocinio (va en %.1f s)" % t)
    shot = me.call("Page.captureScreenshot", {"format": "png"})
    with open(os.path.join(OUT, "inyector.png"), "wb") as f:
        import base64
        f.write(base64.b64decode(shot["data"]))
    # seeking into the middle of a segment is respected
    me.evaluate("document.querySelector('video').currentTime = 4; 1")
    time.sleep(1.2)
    t = me.evaluate("document.querySelector('video').currentTime")
    check(4 <= t < 6, "si saltas tú al medio del segmento, no lo salta (%.1f s)" % t)

    # after a reload the script is there from the first reply on
    me.call("Page.reload", {"ignoreCache": True})
    time.sleep(2.5)
    page = [t for t in inyector.http_json("127.0.0.1", DEBUG, "/json") if t.get("type") == "page"][0]
    me.close()
    me = inyector.DevTools(inyector.socket_url(page, "127.0.0.1", DEBUG))
    deadline = time.time() + 10
    while time.time() < deadline and not me.evaluate("!!(window.results.player)"):
        time.sleep(0.3)
    check(me.evaluate("!!window.__vt && !window.results.player.adPlacements"), "sigue sin anuncios después de recargar")
    me.close()
finally:
    if injector:
        injector.terminate()
        out = injector.communicate(timeout=10)[0]
        print("--- inyector ---\n" + out.strip())
    chrome.terminate()
    chrome.wait(timeout=10)
    site.shutdown()
    shutil.rmtree(WORK, ignore_errors=True)

check("listo: YouTube se recarga una vez" in out, "el inyector avisa que quedó listo")
print("FALLOS: %s" % failures if failures else "e2e del inyector: todo bien")
sys.exit(1 if failures else 0)
