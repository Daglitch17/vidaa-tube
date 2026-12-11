"""Profiles, in Chrome against the demo bridge: each profile with its own channels, history, settings and YouTube
account; "¿Quién está viendo?" when the app opens; adding, renaming and deleting a profile in Ajustes.

  python3 bridge/vidaatube.py --mock --port 8790      # in one terminal
  python3 tests/e2e_profiles.py                       # in another (pip install playwright)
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
URL = ARGS.url


def check(cond, what):
    print(("OK   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


def row(page, label):
    page.evaluate("[].filter.call(document.querySelectorAll('.set-row'), function (r) {"
                  " return r.querySelector('.lbl').textContent.indexOf(%r) === 0 })[0].vtActivate()" % label)
    page.wait_for_timeout(500)


def type_in_prompt(page, text):
    page.keyboard.type(text)
    page.evaluate("document.querySelector('.dialog .kbd .key.go').vtActivate()")


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=ARGS.chrome,
                                args=["--autoplay-policy=no-user-gesture-required", "--no-proxy-server"])
    ctx = browser.new_context(viewport={"width": 1920, "height": 1080})
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    asked = []
    page.on("request", lambda r: asked.append(r.url) if "/api/account" in r.url else None)
    page.goto(URL)
    page.evaluate("localStorage.clear(); sessionStorage.clear()")
    page.goto(URL)
    page.wait_for_timeout(2500)
    ev = page.evaluate

    # the first profile: a channel, a video in the history, the dark theme; signed in to YouTube
    ev("VT.lib.follow({id: 'UCmockChannel000000000001', title: 'Canal Demo Ciencia'});"
       "VT.lib.remember({id: 'mockVid0003', title: 'Uno', t: 30, duration: 90});"
       "VT.settings.set('lang', 'es-419')")
    page.request.post(URL + "/api/account/start")
    page.request.get(URL + "/api/account/poll")
    page.request.get(URL + "/api/account/poll")
    check(page.request.get(URL + "/api/account").json()["signedIn"], "el primer perfil inicia sesión en YouTube")
    check(not ev("VT.profiles.shouldAsk()"), "con un solo perfil no pregunta quién está viendo")

    # Ajustes › Perfil › Agregar un perfil
    ev("VT.app.go('settings')")
    page.wait_for_timeout(500)
    sections = ev("[].map.call(document.querySelectorAll('.set-section'), function (s) { return s.textContent })")
    check(sections[0] == "Perfil", "Ajustes empieza por Perfil: %s" % sections[:3])
    row(page, "Agregar un perfil")
    type_in_prompt(page, "Emilia")
    page.wait_for_timeout(3000)                                   # the app starts again in the new profile
    check(ev("VT.profiles.current().name") == "Emilia", "el perfil nuevo queda abierto")
    check(ev("VT.lib.follows().length") == 0 and ev("VT.lib.history().length") == 0,
          "sin los canales ni el historial del otro perfil")
    check(ev("VT.api.ready()"), "con el mismo puente")
    check(ev("VT.settings.get('lang')") == "es-419", "en el mismo idioma")
    check(not ev("VT.api.account.signedIn"), "y con su propia cuenta de YouTube (sin sesión)")
    pid = ev("VT.profiles.id()")
    check(any("profile=" + pid in u for u in asked), "el puente recibe el perfil")
    ev("VT.lib.follow({id: 'UCmockChannel000000000002', title: 'Canal Demo Juegos'}); VT.settings.set('theme', 'light')")

    # rename
    ev("VT.app.go('settings')")
    page.wait_for_timeout(500)
    row(page, "Cambiar el nombre")
    check(ev("document.querySelector('.prompt-value').textContent") == "Emilia", "el nombre de ahora, para cambiarlo")
    ev("[].filter.call(document.querySelectorAll('.dialog .kbd .key'), function (k) { return /Limpiar/.test(k.textContent) })[0].vtActivate()")
    type_in_prompt(page, "Emi")
    page.wait_for_timeout(500)
    check(ev("VT.profiles.current().name") == "Emi", "cambiar el nombre")
    page.screenshot(path=os.path.join(OUT, "perfiles-ajustes.png"))

    # a new launch of the app: "¿Quién está viendo?"
    page2 = ctx.new_page()                                        # a new tab: a new session, as a new launch
    page2.on("pageerror", lambda e: errors.append(str(e)))
    page.close()
    page2.goto(URL)
    page2.wait_for_timeout(2500)
    names = page2.evaluate("[].map.call(document.querySelectorAll('.who-item .who-name'), function (n) { return n.textContent })")
    check(names == ["Principal", "Emi", "Agregar"], "¿Quién está viendo?: %s" % names)
    check(page2.evaluate("VT.nav.current().textContent") == "EEmi", "con el último perfil elegido")
    page2.screenshot(path=os.path.join(OUT, "perfiles-quien.png"))
    page2.keyboard.press("ArrowLeft")
    page2.keyboard.press("Enter")
    page2.wait_for_timeout(3000)
    check(page2.evaluate("VT.profiles.id()") == "main", "elegir el primer perfil")
    check(not page2.evaluate("!!document.querySelector('.who')"), "y ya no pregunta otra vez")
    check(page2.evaluate("VT.lib.follows().length") == 1 and page2.evaluate("VT.lib.follows()[0].title") == "Canal Demo Ciencia",
          "vuelven sus canales")
    check(page2.evaluate("VT.settings.get('theme')") == "dark", "y sus ajustes")
    check(page2.evaluate("VT.api.account.signedIn"), "y su cuenta de YouTube")

    # delete the other profile
    page2.evaluate("VT.profiles.use(%r)" % pid)
    page2.wait_for_timeout(3000)
    page2.evaluate("VT.app.go('settings')")
    page2.wait_for_timeout(500)
    row(page2, "Borrar este perfil")
    page2.screenshot(path=os.path.join(OUT, "perfiles-borrar.png"))
    page2.evaluate("document.querySelector('.dialog .btn.primary').vtActivate()")
    page2.wait_for_timeout(3000)
    check(page2.evaluate("VT.profiles.list().length") == 1 and page2.evaluate("VT.profiles.id()") == "main",
          "borrar un perfil vuelve al primero")
    left = page2.evaluate("Object.keys(localStorage).filter(function (k) { return k.indexOf('vt.%s.') === 0 })" % pid)
    check(left == [], "y borra lo que tenía en la TV: %s" % left)
    check(page2.evaluate("VT.lib.follows().length") == 1, "sin tocar los canales del primero")

    page2.request.post(URL + "/api/account/signout")
    page2.evaluate("localStorage.clear(); sessionStorage.clear()")
    print("\nerrores de consola:", errors)
    if errors:
        failures.append("errores de consola")
    browser.close()

print("FALLOS: %s" % failures if failures else "e2e de perfiles: todo bien")
sys.exit(1 if failures else 0)
