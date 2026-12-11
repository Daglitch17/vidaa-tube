"""The extras in a real browser, against the bridge in demo mode: signing in with a code, Home and Library with the
account, playlists, Me gusta and Return YouTube Dislike, DeArrow, a live stream, the reports to your YouTube history
and the appearance options.

  python3 bridge/vidaatube.py --mock --port 8790      # in one terminal
  python3 tests/e2e_extras.py                         # in another (pip install playwright)
"""
import argparse
import os
import sys

from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser()
ap.add_argument("--url", default="http://localhost:8790")
ap.add_argument("--chrome", default="/usr/bin/google-chrome")
ARGS = ap.parse_args()
URL = ARGS.url
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")
os.makedirs(OUT, exist_ok=True)

errors, consoles, watch_posts = [], [], []


def shot(page, name):
    page.screenshot(path=os.path.join(OUT, name + ".png"))


def ev(page, js):
    return page.evaluate(js)


def check(cond, what):
    print(("OK   " if cond else "FAIL ") + what)
    if not cond:
        errors.append(what)


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=ARGS.chrome,
                                args=["--autoplay-policy=no-user-gesture-required", "--no-proxy-server"])
    page = browser.new_page(viewport={"width": 1920, "height": 1080})
    page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    page.on("console", lambda m: consoles.append(m.text) if m.type in ("error",) else None)
    page.on("request", lambda r: watch_posts.append(r.url) if "/api/watch" in r.url and r.method == "POST" else None)
    page.goto(URL + "/?reset=1")
    ev(page, "localStorage.clear()")
    page.request.post(URL + "/api/account/signout")          # start signed out
    page.goto(URL)
    page.wait_for_timeout(3000)
    check(ev(page, "document.querySelectorAll('.rail-item').length") == 6, "el menú tiene Biblioteca")
    check("Música" in ev(page, "document.body.innerText"), "inicio sin cuenta: filas por tema")
    shot(page, "01-home-guest")

    # -- sign in from Settings ------------------------------------------------------------------------------
    ev(page, "VT.app.go('settings')")
    page.wait_for_timeout(500)
    check(ev(page, "VT.nav.current().textContent.indexOf('Perfil') === 0"), "Ajustes abre en Perfil")
    for _ in range(4):                                             # Perfil, Agregar, Cambiar el nombre, Iniciar sesión
        if ev(page, "VT.nav.current().textContent.indexOf('Iniciar sesión') >= 0"):
            break
        page.keyboard.press("ArrowDown")
        page.wait_for_timeout(150)
    check(ev(page, "VT.nav.current().textContent.indexOf('Iniciar sesión') >= 0"), "y abajo, Iniciar sesión")
    page.keyboard.press("Enter")
    page.wait_for_timeout(1200)
    check("VTD-MOCK" in ev(page, "document.querySelector('.signin').innerText"), "se muestra el código")
    shot(page, "02-signin-code")
    page.wait_for_timeout(5000)
    check(ev(page, "VT.api.signedIn() && VT.api.account.name") == "Cuenta Demo", "sesión iniciada")
    check(ev(page, "VT.nav.current().textContent").find("Cuenta Demo") >= 0, "Ajustes muestra la cuenta")
    shot(page, "03-settings-account")

    # -- home with the account ----------------------------------------------------------------------------
    ev(page, "VT.app.go('home')")
    page.wait_for_timeout(2500)
    titles = ev(page, "[].map.call(document.querySelectorAll('.page .row-title'), function (t) { return t.textContent })")
    check(titles[:2] == ["Suscripciones", "Recomendados"] and "Listas para ti" in titles, "inicio con cuenta: %s" % titles)
    check(ev(page, "document.querySelectorAll('.card.pl').length") >= 3, "tarjetas de listas")
    shot(page, "04-home-account")

    # -- library -----------------------------------------------------------------------------------------
    ev(page, "VT.app.go('library')")
    page.wait_for_timeout(2000)
    titles = ev(page, "[].map.call(document.querySelectorAll('.page .row-title'), function (t) { return t.textContent })")
    check(titles == ["Ver más tarde", "Tus listas", "Historial de YouTube", "Listas guardadas en esta TV"], "biblioteca: %s" % titles)
    shot(page, "05-library")

    # -- a playlist: save it, play it, the next of the list ----------------------------------------------
    ev(page, "VT.app.open('playlist', {id: 'PLmockList0001'})")
    page.wait_for_timeout(1500)
    check(ev(page, "document.querySelector('.pl-head h1').textContent") == "Mi lista de robótica", "pantalla de la lista")
    check(ev(page, "document.querySelectorAll('.grid .card').length") == 8, "videos de la lista")
    shot(page, "06-playlist")
    page.keyboard.press("ArrowRight")
    page.keyboard.press("ArrowRight")
    page.keyboard.press("Enter")                         # Guardar en esta TV
    page.wait_for_timeout(300)
    check(ev(page, "VT.lib.isSaved('PLmockList0001')"), "lista guardada en la TV")
    page.keyboard.press("ArrowLeft")
    page.keyboard.press("ArrowLeft")
    page.keyboard.press("Enter")                         # Reproducir todo
    page.wait_for_timeout(4500)
    first = ev(page, "VT.app.current().name + ' ' + (document.querySelector('video') || {}).currentTime")
    check(first.startswith("player"), "reproduce la lista: " + first)
    likes = ev(page, "[].map.call(document.querySelectorAll('.p-like .v'), function (n) { return n.textContent })")
    check(likes[0] != "" and likes[1] != "", "conteos de Return YouTube Dislike: %s" % likes)
    page.keyboard.press("ArrowDown")
    page.wait_for_timeout(300)
    shot(page, "07-player-list")
    # like it
    ev(page, "VT.nav.focus(document.querySelectorAll('.p-like')[0]); VT.nav.current().vtActivate()")
    page.wait_for_timeout(1500)
    check(ev(page, "document.querySelectorAll('.p-like')[0].classList.contains('on')"), "Me gusta marcado")
    # the end of the video: next one of the list
    ev(page, "var v = document.querySelector('video'); v.currentTime = v.duration - 0.5")
    page.wait_for_timeout(2500)
    check("Siguiente en la lista" in ev(page, "document.querySelector('.p-next').innerText"), "cuenta atrás de la lista")
    shot(page, "08-next-in-list")
    page.keyboard.press("Enter")
    page.wait_for_timeout(3500)
    hint = ev(page, "document.querySelector('.p-more').textContent")
    check("Lista" in hint, "el siguiente video sigue en la lista")
    ev(page, "VT.app.back()")
    page.wait_for_timeout(800)
    ev(page, "VT.app.back()")
    page.wait_for_timeout(800)

    # -- DeArrow -----------------------------------------------------------------------------------------
    ev(page, "VT.settings.set('dearrow', 'both'); VT.app.go('search', {q: 'robótica'})")
    page.wait_for_timeout(3000)
    titles = ev(page, "[].map.call(document.querySelectorAll('.search-results .card .title'), function (t) { return t.textContent })")
    check(any(t.startswith("Lo que de verdad pasa") for t in titles), "DeArrow cambia títulos")
    live_card = ev(page, "!!document.querySelector('.badge.live')")
    check(live_card, "la búsqueda trae una transmisión en vivo")
    shot(page, "09-search-dearrow")

    # -- live --------------------------------------------------------------------------------------------
    ev(page, "VT.app.open('player', {id: 'mockLiveVid', item: {id: 'mockLiveVid', title: 'En vivo', live: true}})")
    page.wait_for_timeout(7000)
    t1 = ev(page, "document.querySelector('video').currentTime")
    page.wait_for_timeout(2500)
    t2 = ev(page, "document.querySelector('video').currentTime")
    check(t2 > t1 > 0, "el en vivo avanza (%.1f -> %.1f)" % (t1, t2))
    check("EN VIVO" in ev(page, "document.querySelector('.p-times').innerText"), "barra muestra EN VIVO")
    check(ev(page, "VT.app.current().screen && document.querySelector('.player').classList.contains('live')"), "modo en vivo")
    ev(page, "document.querySelector('.player').classList.add('ui')")
    shot(page, "10-live")
    ev(page, "VT.app.back()")
    page.wait_for_timeout(600)

    # -- appearance and the simple settings ---------------------------------------------------------------------
    ev(page, "VT.settings.set('theme', 'light'); VT.settings.set('accent', 'purple'); VT.app.go('home')")
    page.wait_for_timeout(2500)
    check(ev(page, "document.documentElement.className").find("t-light") >= 0, "tema claro")
    check(ev(page, "getComputedStyle(document.body).backgroundColor") == "rgb(249, 249, 249)", "fondo claro")
    shot(page, "11-home-light")
    ev(page, "VT.app.go('settings')")
    page.wait_for_timeout(500)
    sections = ev(page, "[].map.call(document.querySelectorAll('.set-section'), function (s) { return s.textContent })")
    check(sections == ["Perfil", "Cuenta de YouTube", "Puente", "Desde el celular", "Idioma y país", "Reproducción",
                       "SponsorBlock", "Apariencia", "Instalar en la TV", "Más"], "Ajustes, en pocas secciones: %s" % sections)
    rows = ev(page, "document.querySelectorAll('.set-row').length")
    check(rows <= 26, "y pocas opciones (%d)" % rows)
    shot(page, "12-settings-light")
    # SponsorBlock: one choice instead of one per category
    ev(page, "[].filter.call(document.querySelectorAll('.set-row'), function (r) { return r.textContent.indexOf('Saltar patrocinios') === 0 })[0].vtCycle(1)")
    check(ev(page, "VT.settings.get('sbMode') === 'auto' && VT.settings.behaviour('selfpromo') === 'skip'"),
          "«Saltar todo solo» salta también la autopromoción")
    ev(page, "VT.settings.set('sbMode', 'recommended')")
    # the fonts come with the app: every text in Roboto
    fonts = ev(page, "document.fonts ? document.fonts.check('500 24px \"VT Roboto\"') : true")
    check(fonts, "la fuente de la app está cargada")
    check(ev(page, "getComputedStyle(document.querySelector('.set-row .val')).fontFamily").startswith('"VT Roboto"'),
          "los textos usan la fuente de la app")
    ev(page, "VT.settings.set('theme', 'black')")
    ev(page, "VT.nav.focus([].filter.call(document.querySelectorAll('.set-row'), function (r) { return r.textContent.indexOf('Tema') === 0 })[0])")
    page.wait_for_timeout(400)
    shot(page, "13-settings-black")
    ev(page, "VT.settings.set('theme', 'dark'); VT.settings.set('subSize', 'large')")
    ev(page, "VT.app.open('player', {id: 'mockVid0003'})")
    page.wait_for_timeout(4500)
    ev(page, "document.querySelector('video').currentTime = 2; document.querySelector('.player').classList.add('ui')")
    page.wait_for_timeout(1200)
    ev(page, "VT.nav.focus(document.querySelector('.p-scrub'))")
    shot(page, "14-player-subs")
    check(ev(page, "document.getElementById('vt-theme').textContent.indexOf('.subs span{font-size:5rem') >= 0"),
          "subtítulos grandes")
    ev(page, "VT.app.back()")
    page.wait_for_timeout(1500)

    check(len(watch_posts) >= 2, "reportes al historial de YouTube: %d" % len(watch_posts))

    # -- languages and countries: all of YouTube's, for its answers and for the menus ---------------------------
    asked = []
    page.on("request", lambda r: asked.append(r.url) if "/api/" in r.url else None)
    ev(page, "VT.app.go('settings')")
    page.wait_for_timeout(500)
    def open_row(label):
        ev(page, "[].filter.call(document.querySelectorAll('.set-row'), function (r) { return r.querySelector('.lbl')"
                 ".firstChild.nodeValue === %r })[0].vtActivate()" % label)
        page.wait_for_timeout(400)
    open_row("Idioma")
    langs = ev(page, "document.querySelectorAll('.panel .opt').length")
    check(langs >= 80, "todos los idiomas de YouTube: %d" % langs)
    check(ev(page, "VT.nav.current().textContent.indexOf('Español (Latinoamérica)') >= 0"), "el menú abre en el idioma elegido")
    shot(page, "15-idiomas")
    ev(page, "[].filter.call(document.querySelectorAll('.panel .opt'), function (o) { return o.textContent.indexOf('English (US)') >= 0 })[0].vtActivate()")
    page.wait_for_timeout(3500)                                  # the page reloads in English
    check(ev(page, "document.documentElement.lang") == "en", "la app se recarga en inglés")
    rail = ev(page, "[].map.call(document.querySelectorAll('.rail-item .lbl'), function (s) { return s.textContent })")
    check(rail[:2] == ["Search", "Home"], "el menú lateral en inglés: %s" % rail)
    check("Subscriptions" in ev(page, "document.body.innerText"), "el inicio en inglés")
    check(any("hl=en" in u for u in asked), "el puente recibe el idioma (hl=en)")
    ev(page, "VT.app.go('settings')")
    page.wait_for_timeout(500)
    sections = ev(page, "[].map.call(document.querySelectorAll('.set-section'), function (s) { return s.textContent })")
    check(sections[:4] == ["Profile", "YouTube account", "Bridge", "From your phone"], "Ajustes en inglés: %s" % sections)
    open_row("Country")
    names = ev(page, "[].map.call(document.querySelectorAll('.panel .opt'), function (o) { return o.textContent })")
    check(len(names) >= 100 and any("United States" in n for n in names), "los países de YouTube: %d" % len(names))
    ev(page, "[].filter.call(document.querySelectorAll('.panel .opt'), function (o) { return o.textContent.indexOf('United States') >= 0 })[0].vtActivate()")
    page.wait_for_timeout(2500)
    check(ev(page, "VT.settings.get('region')") == "US", "país: Estados Unidos")
    check(any("gl=US" in u for u in asked), "el puente recibe el país (gl=US)")
    ev(page, "VT.app.go('settings')")
    page.wait_for_timeout(500)
    shot(page, "16-settings-english")
    ev(page, "VT.settings.set('lang', 'de'); location.reload()")
    page.wait_for_timeout(3000)
    check(ev(page, "document.documentElement.lang") == "de" and "Abos" in ev(page, "document.body.innerText"),
          "y en alemán")
    shot(page, "17-home-deutsch")
    page.request.post(URL + "/api/account/signout")
    ev(page, "VT.settings.set('lang', 'en'); location.reload()")
    page.wait_for_timeout(3500)
    check("Music" in ev(page, "document.body.innerText"), "sin cuenta, los temas del inicio en inglés")
    ev(page, "localStorage.clear()")
    browser.close()

print("\nerrores de consola:", [c for c in consoles if "favicon" not in c][:8])
print("FALLOS:" if errors else "todo bien", errors)
sys.exit(1 if errors else 0)
