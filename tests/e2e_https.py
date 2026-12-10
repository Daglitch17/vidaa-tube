"""The copy of the app on the internet (as GitHub Pages serves it, on https) using a bridge at home on https, as on
the Raspberry Pi: the home screen and a video have to come through the bridge from the other address.

  python3 tests/e2e_https.py            (needs Chrome, openssl and Playwright)
"""
import argparse
import functools
import os
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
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


WORK = tempfile.mkdtemp(prefix="vt-https-")
CERT, KEY = os.path.join(WORK, "certificado.pem"), os.path.join(WORK, "clave.pem")
subprocess.run(["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes",
                "-days", "2", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1",
                "-keyout", KEY, "-out", CERT], check=True, capture_output=True)


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


# "GitHub Pages": the repository's files on https, at another address than the bridge
pages = ThreadingHTTPServer(("127.0.0.1", free_port()), functools.partial(Quiet, directory=ROOT))
ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
ctx.load_cert_chain(CERT, KEY)
pages.socket = ctx.wrap_socket(pages.socket, server_side=True)
threading.Thread(target=pages.serve_forever, daemon=True).start()
PAGES = "https://localhost:%d" % pages.server_address[1]

BRIDGE_PORT = free_port()
bridge = subprocess.Popen([sys.executable, os.path.join(ROOT, "bridge", "vidaatube.py"), "--mock", "--port",
                           str(BRIDGE_PORT), "--certificado", CERT, "--clave", KEY],
                          stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
BRIDGE = "https://localhost:%d" % BRIDGE_PORT
try:
    time.sleep(2.5)
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=ARGS.chrome,
                                    args=["--autoplay-policy=no-user-gesture-required", "--no-proxy-server"])
        context = browser.new_context(viewport={"width": 1920, "height": 1080}, ignore_https_errors=True)
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(PAGES + "/?bridge=" + BRIDGE)
        page.wait_for_timeout(4000)
        check(page.url.startswith(PAGES + "/app/"), "la página de inicio lleva a la app (%s)" % page.url)
        source = page.evaluate("VT.api.backend && VT.api.backend.kind + ' ' + VT.api.backend.base")
        check(source == "bridge " + BRIDGE, "la app usa el puente en https (%s)" % source)
        cards = page.evaluate("document.querySelectorAll('.card').length")
        check(cards > 5, "el inicio carga videos desde el puente (%d)" % cards)
        page.screenshot(path=os.path.join(OUT, "https-inicio.png"))
        page.evaluate("VT.app.open('player', {id: 'mockVid0007'})")
        page.wait_for_timeout(5000)
        t = page.evaluate("document.querySelector('video') ? document.querySelector('video').currentTime : -1")
        check(t > 1, "el video se reproduce a través del puente en https (%.1f s)" % t)

        # the bridge written in Ajustes (not in the address) goes with the entry installed in the TV's menu
        page.goto(PAGES + "/app/")
        page.evaluate("VT.settings.set('backend', 'bridge'); VT.settings.set('bridgeUrl', '%s')" % BRIDGE)
        entry = page.evaluate("VT.install.url()")
        check(entry.startswith(PAGES + "/app/?bridge=" + BRIDGE.replace(":", "%3A").replace("/", "%2F")) and "launcher=1" in entry,
              "la app instalada lleva la dirección del puente (%s)" % entry)

        # the TV is on before the Raspberry: the app waits and comes in by itself when the bridge answers
        late_port = free_port()
        late = "https://localhost:%d" % late_port
        page.goto(PAGES + "/?bridge=" + late)
        page.wait_for_timeout(3000)
        check("se conecta sola" in page.evaluate("document.body.innerText"), "sin puente, dice que se conectará sola")
        page.screenshot(path=os.path.join(OUT, "https-esperando.png"))
        second = subprocess.Popen([sys.executable, os.path.join(ROOT, "bridge", "vidaatube.py"), "--mock", "--port",
                                   str(late_port), "--certificado", CERT, "--clave", KEY, "--quiet"],
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            cards = 0
            for _ in range(30):
                page.wait_for_timeout(1000)
                cards = page.evaluate("document.querySelectorAll('.card').length")
                if cards > 5:
                    break
            check(cards > 5, "al prender el puente, la app entra sola (%d videos)" % cards)
        finally:
            second.terminate()
            second.wait(timeout=10)
        check(not errors, "sin errores de JavaScript %s" % errors[:2])
        browser.close()
finally:
    bridge.terminate()
    out = bridge.communicate(timeout=10)[0]
    pages.shutdown()
    shutil.rmtree(WORK, ignore_errors=True)

check("Dirección del puente:            https://localhost:%d" % BRIDGE_PORT in out, "el puente muestra su dirección https")
print("FALLOS: %s" % failures if failures else "e2e de https: todo bien")
sys.exit(1 if failures else 0)
