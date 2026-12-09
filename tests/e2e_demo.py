"""End to end in a real browser, against the bridge in demo mode (no internet needed).

  python3 bridge/vidaatube.py --mock --port 8790      # in one terminal
  python3 tests/e2e_demo.py                           # in another (pip install playwright)

The demo videos are H.264: use Google Chrome (Playwright's own Chromium has no H.264). Pass its path with
--chrome if it is not /usr/bin/google-chrome. Screenshots land in tests/out/.
"""

import argparse
import os
import sys

from playwright.sync_api import sync_playwright

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")
VIDEO = "(() => { const v = document.querySelector('video'); return v ? {t: v.currentTime, h: v.videoHeight} : null })()"
FOCUS = "(() => { const f = document.querySelector('.focus'); return f ? f.className : '' })()"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://localhost:8790")
    ap.add_argument("--chrome", default="/usr/bin/google-chrome")
    args = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=args.chrome, args=["--autoplay-policy=no-user-gesture-required"])
        page = browser.new_page(viewport={"width": 1920, "height": 1080})
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(args.url)
        page.wait_for_timeout(3000)
        page.screenshot(path=os.path.join(OUT, "home.png"))
        assert "card" in page.evaluate(FOCUS), "la primera fila no tomó el foco"
        page.keyboard.press("Enter")                       # first video
        page.wait_for_timeout(4000)
        v = page.evaluate(VIDEO)
        assert v and v["h"] == 720, "no se reproduce en 720p: %r" % v
        page.evaluate("document.querySelector('video').currentTime = 7.5")
        page.wait_for_timeout(1500)
        v = page.evaluate(VIDEO)
        assert v["t"] >= 14, "SponsorBlock no saltó el patrocinio: %r" % v
        page.screenshot(path=os.path.join(OUT, "player.png"))
        browser.close()
    assert not errors, errors
    print("e2e: todo bien (capturas en %s)" % OUT)


if __name__ == "__main__":
    sys.exit(main())
