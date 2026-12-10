"""The window that installs VidaaTube in the TV's apps, in Chrome with a pretend VIDAA (its JavaScript functions and
its list of apps in memory), against the demo bridge.

  python3 bridge/vidaatube.py --mock --port 8790      # in one terminal
  python3 tests/e2e_install.py                        # in another (pip install playwright)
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

# a TV with two apps installed; its list of apps lives in localStorage so it survives a reload
FAKE_VIDAA = """
(function () {
  var KEY = '__fake_appinfo';
  if (!localStorage.getItem(KEY)) {
    localStorage.setItem(KEY, JSON.stringify({AppInfo: [{Id: 'netflix', AppName: 'Netflix'}, {Id: 'yt', AppName: 'YouTube'}]}));
  }
  window.Hisense_GetOSVersion = function () { return 'VIDAA 7.0'; };
  window.Hisense_GetInsecureDomain = function () { return ['localhost']; };
  window.Hisense_AddInsecureDomain = function () { return 0; };
  window.HiUtils_createRequest = function (op, args) {
    if (args.path !== 'websdk/Appinfo.json' || args.mode !== 6) return {ret: false, msg: 'bad path'};
    if (op === 'fileRead') return {ret: true, msg: localStorage.getItem(KEY)};
    if (op === 'fileWrite') { JSON.parse(args.writedata); localStorage.setItem(KEY, args.writedata); return {ret: true, msg: ''}; }
    return {ret: false, msg: 'bad op'};
  };
  window.omi_platform = {sendPlatformMessage: function (m) { window.__refreshed = (window.__refreshed || 0) + 1; }};
})();
"""


def check(cond, what):
    print(("OK   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


def apps(page):
    return json.loads(page.evaluate("localStorage.getItem('__fake_appinfo')"))["AppInfo"]


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=ARGS.chrome, args=["--no-proxy-server"])
    page = browser.new_page(viewport={"width": 1920, "height": 1080})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script(FAKE_VIDAA)
    page.goto(ARGS.url)
    page.evaluate("localStorage.clear(); sessionStorage.clear()")
    page.goto(ARGS.url)
    page.wait_for_timeout(7500)
    check("Instalar VidaaTube en tu TV" in page.evaluate("document.body.innerText"), "la ventana de instalar aparece sola")
    page.screenshot(path=os.path.join(OUT, "instalar.png"))
    page.keyboard.press("Enter")                                   # "Instalar" has the focus
    page.wait_for_timeout(600)
    listed = apps(page)
    mine = [a for a in listed if a.get("Id") == "vidaatube"]
    check(len(listed) == 3 and mine and mine[0]["URL"].endswith("?launcher=1"), "VidaaTube en la lista de apps")
    check([a["Id"] for a in listed[:2]] == ["netflix", "yt"], "las otras apps siguen ahí")
    check(page.evaluate("window.__refreshed") >= 1, "se pidió refrescar el menú")
    check("Listo" in page.evaluate("document.querySelector('.dialog').innerText"), "dice que quedó instalada")
    page.screenshot(path=os.path.join(OUT, "instalar-listo.png"))
    page.keyboard.press("Enter")

    # opened from the TV's apps: no window
    page.goto(ARGS.url + "/?launcher=1")
    page.wait_for_timeout(7500)
    check("Instalar VidaaTube en tu TV" not in page.evaluate("document.body.innerText"), "abierta desde el menú: no pregunta")

    # Ajustes: installed; remove; restore the list as it was
    page.evaluate("VT.app.go('settings')")
    page.wait_for_timeout(500)
    text = page.evaluate("document.body.innerText")
    check("Abierta desde el menú" in text and "Quitar del menú de apps" in text and "Restaurar la lista" in text,
          "Ajustes muestra la instalación")
    page.evaluate("VT.install.remove()")
    check([a["Id"] for a in apps(page)] == ["netflix", "yt"], "quitar la deja como estaba")
    page.evaluate("VT.install.run()")
    page.wait_for_timeout(300)
    page.evaluate("VT.install.restore()")
    check([a["Id"] for a in apps(page)] == ["netflix", "yt"], "restaurar vuelve a la lista original")

    # an entry an earlier version added ("YouTube sin anuncios") is taken out when the app starts
    page.evaluate("""(function () { var d = JSON.parse(localStorage.getItem('__fake_appinfo'));
      d.AppInfo.push({Id: 'vidaatube-yttv', AppName: 'YouTube sin anuncios'});
      localStorage.setItem('__fake_appinfo', JSON.stringify(d)); })()""")
    page.evaluate("VT.install.tidy()")
    check([a["Id"] for a in apps(page)] == ["netflix", "yt"], "quita la entrada vieja de «YouTube sin anuncios»")

    # the entry gets the current icon by itself (the logo changed in 0.6.2)
    page.evaluate("""(function () { var d = JSON.parse(localStorage.getItem('__fake_appinfo'));
      d.AppInfo.forEach(function (a) { if (a.Id === 'vidaatube') { a.IconURL = a.Icon_96 = 'http://x/img/icon.png'; } });
      localStorage.setItem('__fake_appinfo', JSON.stringify(d)); })()""")
    page.evaluate("VT.install.run()")
    page.wait_for_timeout(300)
    page.evaluate("""(function () { var d = JSON.parse(localStorage.getItem('__fake_appinfo'));
      d.AppInfo.forEach(function (a) { if (a.Id === 'vidaatube') { a.IconURL = a.Icon_96 = a.Image = a.Thumb = 'http://x/img/icon.png'; } });
      localStorage.setItem('__fake_appinfo', JSON.stringify(d)); })()""")
    page.evaluate("VT.install.tidy()")
    mine = [a for a in apps(page) if a["Id"] == "vidaatube"]
    check(mine and mine[0]["IconURL"].endswith("/img/icono.png") and mine[0]["Thumb"] == mine[0]["IconURL"],
          "el ícono del menú se actualiza solo")
    page.evaluate("VT.install.remove()")

    # "no volver a preguntar"
    page.goto(ARGS.url)
    page.evaluate("sessionStorage.clear(); localStorage.removeItem('vt.install.done')")
    page.goto(ARGS.url)
    page.wait_for_timeout(7500)
    page.evaluate("[].filter.call(document.querySelectorAll('.dialog .btn'), function (b) { return b.textContent === 'No volver a preguntar' })[0].vtActivate()")
    page.evaluate("sessionStorage.clear()")
    page.goto(ARGS.url)
    page.wait_for_timeout(7500)
    check("Instalar VidaaTube en tu TV" not in page.evaluate("document.body.innerText"), "no vuelve a preguntar")

    # a list that cannot be read is never written
    page.evaluate("localStorage.clear(); sessionStorage.clear(); localStorage.setItem('__fake_appinfo', 'roto')")
    page.goto(ARGS.url)
    page.wait_for_timeout(1500)
    page.evaluate("VT.install.run()")
    page.wait_for_timeout(300)
    check(page.evaluate("localStorage.getItem('__fake_appinfo')") == "roto", "una lista ilegible no se toca")
    browser.close()

check(not errors, "sin errores de JavaScript %s" % errors[:2])
print("FALLOS: %s" % failures if failures else "e2e de instalar: todo bien")
sys.exit(1 if failures else 0)
