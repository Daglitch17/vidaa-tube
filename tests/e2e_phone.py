"""Sending from a phone, in Chrome against the demo bridge: the phone's page (/enviar) sends a link, a search or a
share from YouTube's app, and the TV opens it at once; Ajustes shows the QR code of the page.

  python3 bridge/vidaatube.py --mock --port 8790      # in one terminal
  python3 tests/e2e_phone.py                          # in another (pip install playwright)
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


def check(cond, what):
    print(("OK   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=ARGS.chrome,
                                args=["--autoplay-policy=no-user-gesture-required", "--no-proxy-server"])
    tv = browser.new_page(viewport={"width": 1920, "height": 1080})
    errors = []
    tv.on("pageerror", lambda e: errors.append(str(e)))
    tv.goto(ARGS.url)
    tv.evaluate("localStorage.clear()")
    tv.goto(ARGS.url)
    tv.wait_for_timeout(2500)
    ev = tv.evaluate

    # Ajustes › Desde el celular: the QR code of the phone's page
    ev("VT.app.go('settings')")
    tv.wait_for_timeout(500)
    ev("[].filter.call(document.querySelectorAll('.set-row'), function (r) { return r.querySelector('.lbl')"
       ".firstChild.nodeValue === 'Mandar videos desde el celular' })[0].vtActivate()")
    tv.wait_for_timeout(1500)
    check(ev("!!document.querySelector('.phone .qr svg path')"), "Ajustes muestra el código QR")
    check(ev("document.querySelector('.phone .install-url').textContent") == ARGS.url + "/enviar",
          "con la dirección de la página del celular")
    tv.screenshot(path=os.path.join(OUT, "celular-qr.png"))
    tv.keyboard.press("Escape")
    tv.wait_for_timeout(300)
    ev("VT.app.go('home')")
    tv.wait_for_timeout(1500)

    # the phone
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True,
                              has_touch=True, locale="es-MX",
                              user_agent="Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 "
                                         "(KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36")
    phone = ctx.new_page()
    phone.goto(ARGS.url + "/enviar")
    phone.wait_for_timeout(800)
    check(phone.title().startswith("VidaaTube"), "la página del celular abre")
    check(phone.evaluate("!document.getElementById('tip-android').hidden"), "con el consejo para Android")
    phone.screenshot(path=os.path.join(OUT, "celular-pagina.png"))

    phone.fill("#text", "https://youtu.be/mockVid0007?t=20")
    phone.click("#send")
    phone.wait_for_timeout(2500)
    check("se reproduce en la TV" in phone.inner_text("#status"), "el celular dice que se reproduce en la TV")
    check(ev("VT.app.current().name") == "player", "la TV abre el video")
    check("#7" in ev("document.querySelector('.p-title').textContent"), "el video mandado")
    check(ev("document.querySelector('video').currentTime") >= 19, "desde el segundo que traía el link")
    tv.screenshot(path=os.path.join(OUT, "celular-tv-video.png"))
    phone.screenshot(path=os.path.join(OUT, "celular-enviado.png"))

    # a search from the phone
    phone.fill("#text", "robótica")
    phone.press("#text", "Enter")
    phone.wait_for_timeout(2500)
    check(ev("VT.app.current().name") == "search", "una búsqueda abre Buscar en la TV")
    check("robótica" in ev("document.body.innerText"), "con lo que se escribió en el celular")

    # shared from YouTube's app (Android's Share menu opens /enviar?text=…)
    phone.goto(ARGS.url + "/enviar?title=Un+video&text=Mira+esto+https%3A%2F%2Fyoutu.be%2FmockVid0008%3Fsi%3Dabc")
    phone.wait_for_timeout(2500)
    check("#8" in (ev("VT.app.current().name === 'player' && document.querySelector('.p-title').textContent") or ""),
          "lo compartido desde YouTube se reproduce en la TV")
    check(phone.evaluate("location.search") == "", "la página limpia su dirección")
    check(phone.evaluate("document.querySelectorAll('#recent li').length") >= 2, "y recuerda lo último mandado")

    # not a YouTube link
    phone.fill("#text", "https://example.com/video")
    phone.click("#send")
    phone.wait_for_timeout(1000)
    check("No se pudo mandar" in phone.inner_text("#status"), "un link que no es de YouTube se rechaza")

    # the manifest lets Android offer the page in YouTube's Share menu
    manifest = phone.evaluate("fetch('/enviar.webmanifest').then(function (r) { return r.json() })")
    check(manifest["share_target"]["params"]["text"] == "text", "la página se puede instalar para Compartir")
    check(phone.evaluate("navigator.serviceWorker.getRegistration('/enviar').then(function (r) { return !!r })"),
          "con su service worker")

    ev("localStorage.clear()")
    print("\nerrores de consola:", errors)
    if errors:
        failures.append("errores de consola")
    browser.close()

print("FALLOS: %s" % failures if failures else "e2e del celular: todo bien")
sys.exit(1 if failures else 0)
