"""The player's habits taken from Playtube, in a real browser against the demo bridge: the speed chosen stays for
the next video, a stream cut before its end starts again from where it was, autoplay does not go back to a video
already played, and YouTube's bot check gets its own message (not "sign in").

  python3 bridge/vidaatube.py --mock --port 8790      # in one terminal
  python3 tests/e2e_player.py                         # in another (pip install playwright)
"""
import argparse
import json
import os
import sys

from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser()
ap.add_argument("--url", default="http://localhost:8790")
ap.add_argument("--chrome", default="/usr/bin/google-chrome")
ARGS = ap.parse_args()
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")
os.makedirs(OUT, exist_ok=True)
failures = []


def check(cond, what):
    print(("OK   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=ARGS.chrome,
                                args=["--autoplay-policy=no-user-gesture-required", "--no-proxy-server"])
    page = browser.new_page(viewport={"width": 1920, "height": 1080})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(ARGS.url)
    page.evaluate("localStorage.clear()")
    page.goto(ARGS.url)
    page.wait_for_timeout(2500)
    ev = page.evaluate

    # the speed chosen stays for the next video
    ev("VT.app.open('player', {id: 'mockVid0031'})")
    page.wait_for_timeout(3500)
    ev("[].filter.call(document.querySelectorAll('.pbtn'), function (b) { return b.textContent.indexOf('Velocidad') >= 0 })[0].vtActivate()")
    page.wait_for_timeout(300)
    ev("[].filter.call(document.querySelectorAll('.opt'), function (o) { return o.textContent.indexOf('1.5x') >= 0 })[0].vtActivate()")
    page.wait_for_timeout(300)
    check(ev("document.querySelector('video').playbackRate") == 1.5, "velocidad 1.5x")
    ev("VT.app.replace('player', {id: 'mockVid0032'})")
    page.wait_for_timeout(3500)
    check(ev("document.querySelector('video').playbackRate") == 1.5, "el siguiente video sigue a 1.5x")
    ev("VT.settings.set('speed', 1)")

    # a stream that stops before its end starts again from there
    ev("var v = document.querySelector('video'); v.currentTime = 40; v.dispatchEvent(new Event('ended'))")
    page.wait_for_timeout(4000)
    t = ev("document.querySelector('video').currentTime")
    check(38 <= t <= 50 and not ev("document.querySelector('.p-next').classList.contains('on')"),
          "un corte antes del final vuelve a empezar desde ahí (%.1f s)" % t)

    # autoplay skips a video already played
    played = ev("(function () { var cards = document.querySelectorAll('.p-panel .card'); return null })()")
    ev("VT.app.replace('player', {id: 'mockVid0033'})")   # its first related video is mockVid0034
    page.wait_for_timeout(3500)
    ev("VT.app.replace('player', {id: 'mockVid0034'})")
    page.wait_for_timeout(3500)
    ev("VT.app.replace('player', {id: 'mockVid0033'})")
    page.wait_for_timeout(3500)
    ev("var v = document.querySelector('video'); v.currentTime = v.duration - 0.3")
    page.wait_for_timeout(2500)
    nxt = ev("document.querySelector('.p-next .t').textContent")
    check("#34" not in nxt and nxt != "", "la reproducción automática no repite un video ya visto (%s)" % nxt)
    ev("VT.app.back()")
    page.wait_for_timeout(800)

    # YouTube's bot check: its own message, not "sign in"
    blocked = {"error": {"kind": "blocked", "message": "La protección contra bots de YouTube está rechazando los "
                         "videos pedidos desde tu conexión a internet. El bloqueo viene de YouTube y se quita solo."}}
    page.route("**/api/video?*", lambda route: route.fulfill(status=503, content_type="application/json",
                                                           body=json.dumps(blocked)))
    ev("VT.app.open('player', {id: 'mockVid0035'})")
    page.wait_for_timeout(2500)
    text = ev("document.querySelector('.player .message').innerText")
    check("bloquea tu conexión" in text and "se quita solo" in text, "mensaje del bloqueo de YouTube")
    page.screenshot(path=os.path.join(OUT, "player-bloqueo.png"))
    browser.close()

check(not errors, "sin errores de JavaScript %s" % errors[:2])
print("FALLOS: %s" % failures if failures else "e2e del reproductor: todo bien")
sys.exit(1 if failures else 0)
