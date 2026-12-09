"""Seeking as in YouTube's TV app, in Chrome against the demo bridge: ◀ ▶ show the picture where you are going and its
chapter; OK goes there; Back cancels and the video goes on; ▲ shows the chapters with their pictures.

  python3 bridge/vidaatube.py --mock --port 8790      # in one terminal
  python3 tests/e2e_seek.py                           # in another (pip install playwright)
"""
import argparse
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
NOW = "document.querySelector('video').currentTime"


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
    page.evaluate("VT.app.open('player', {id: 'mockVid0040'})")
    page.wait_for_timeout(4500)
    ev = page.evaluate

    # ▶: the picture of where the seek goes, its chapter and time; the video keeps playing meanwhile
    # (from 38 s: no SponsorBlock segment is skipped by itself before 50 s in the demo video)
    ev("document.querySelector('video').currentTime = 38")
    page.wait_for_timeout(800)
    start = ev(NOW)
    page.keyboard.press("ArrowRight")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(400)
    check(ev("document.querySelector('.p-preview').classList.contains('on')"), "la vista previa aparece")
    check("/mock/sb/M" in ev("document.querySelector('.pv-img').style.backgroundImage"), "con la imagen de ese punto")
    check(ev("document.querySelector('.pv-chap').textContent") in ("Parte 1", "Parte 2"), "con el nombre del capítulo")
    check("Atrás para cancelar" in ev("document.querySelector('.p-seekhint').textContent"), "dice cómo cancelar")
    page.screenshot(path=os.path.join(OUT, "seek-vista-previa.png"))
    # Back: cancelled, the video goes on from where it was
    page.keyboard.press("Escape")
    page.wait_for_timeout(3600)
    now = ev(NOW)
    check(start < now < start + 8 and not ev("document.querySelector('.p-preview').classList.contains('on')"),
          "Atrás cancela y el video sigue (%.1f → %.1f)" % (start, now))

    # ▶ ▶ ▶ then OK: goes there at once
    before = ev(NOW)
    for _ in range(3):
        page.keyboard.press("ArrowRight")
    page.keyboard.press("Enter")
    page.wait_for_timeout(800)
    check(ev(NOW) > before + 25, "OK va al punto elegido (%.1f → %.1f)" % (before, ev(NOW)))

    # ▲ from the bar: the chapters with their pictures; ▶ then OK goes to the next one
    ev("document.querySelector('video').currentTime = 5")
    page.wait_for_timeout(500)
    ev("VT.nav.focus(document.querySelector('.p-scrub'))")
    page.keyboard.press("ArrowUp")
    page.wait_for_timeout(500)
    cards = ev("document.querySelectorAll('.p-chapters .pc-card').length")
    painted = ev("[].filter.call(document.querySelectorAll('.p-chapters .pc-img'), function (d) { return /mock\\/sb/.test(d.style.backgroundImage) }).length")
    check(cards == 4 and painted == 4, "▲ muestra los 4 capítulos con su imagen")
    check(ev("document.querySelector('.player').classList.contains('chapters')"), "en modo capítulos")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(300)
    page.screenshot(path=os.path.join(OUT, "seek-capitulos.png"))
    page.keyboard.press("Enter")
    page.wait_for_timeout(800)
    t = ev(NOW)
    check(20 <= t < 24, "OK en un capítulo va a su inicio (%.1f)" % t)

    # ▲ then Back: nothing changes
    before = ev(NOW)
    ev("VT.nav.focus(document.querySelector('.p-scrub'))")
    page.keyboard.press("ArrowUp")
    page.wait_for_timeout(300)
    page.keyboard.press("ArrowRight")
    page.keyboard.press("ArrowRight")
    page.keyboard.press("Escape")
    page.wait_for_timeout(1000)
    check(not ev("document.querySelector('.player').classList.contains('chapters')") and before <= ev(NOW) < before + 3,
          "Atrás en los capítulos cancela")

    # a seek not confirmed happens by itself after a few seconds
    before = ev(NOW)
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(3600)
    check(ev(NOW) > before + 10, "sin OK, el salto se hace solo (%.1f → %.1f)" % (before, ev(NOW)))

    # the panel's chapters (▼) have their picture too
    ev("VT.nav.focus(document.querySelector('#p-play'))")
    page.keyboard.press("ArrowDown")
    page.wait_for_timeout(600)
    check(ev("[].filter.call(document.querySelectorAll('.p-panel .pc-img'), function (d) { return /mock\\/sb/.test(d.style.backgroundImage) }).length") == 4,
          "los capítulos del panel tienen imagen")
    browser.close()

check(not errors, "sin errores de JavaScript %s" % errors[:2])
print("FALLOS: %s" % failures if failures else "e2e de adelantar: todo bien")
sys.exit(1 if failures else 0)
