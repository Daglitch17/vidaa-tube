#!/usr/bin/env python3
"""VidaaTube — inyector: la app oficial de YouTube para TV, sin anuncios y con SponsorBlock.

Como TizenTube en Samsung: la TV abre www.youtube.com/tv y este programa, desde otro aparato de la misma red
(tu laptop, o un celular Android con Termux), le mete app/inject/youtube-tv.js por el puerto de depuración de
VIDAA. Solo hace falta al abrir YouTube: lo inyectado se queda en la página mientras la uses.

Antes, una vez, en la TV: en el Navegador abre  hisense://debug , elige  debug_on  y apaga y prende la TV.

  python bridge/inyector.py                 busca la TV en tu red y se queda esperando a que abras YouTube
  python bridge/inyector.py 192.168.1.84    con la dirección de la TV
  python bridge/inyector.py --diagnostico   revisa la TV y dice qué encontró, sin inyectar nada

Solo usa la biblioteca estándar de Python (3.6 o más nueva): funciona igual en Termux.
"""

import argparse
import base64
import json
import os
import re
import socket
import struct
import sys
import threading
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, "..", "app", "inject", "youtube-tv.js")
MEMORY = os.path.join(os.path.expanduser("~"), ".vidaatube-inyector.json")
# the remote debugging ports VIDAA's guide names, by chip (9222 MT5658/MT5659/MSD6586, 9224 some MT5658,
# 9226 MSD6886); 9229-9230 are other usual Chromium ones
PORTS = [9222, 9226, 9224, 9223, 9225, 9229, 9230]
YOUTUBE_TV = r"^https?://(www\.)?youtube\.com/tv"
TV_AGENT = ("Mozilla/5.0 (SMART-TV; Linux; Tizen 6.5) AppleWebKit/537.36 (KHTML, like Gecko) "
            "SamsungBrowser/3.0 TV Safari/537.36")
SB_CATEGORIES = ["sponsor", "selfpromo", "interaction"]


def say(*parts):
    print(time.strftime("%H:%M:%S"), *parts, flush=True)


# ---- the TV's debugging port -------------------------------------------------------------------------------
def http_json(host, port, path, timeout=3.0):
    with urllib.request.urlopen("http://%s:%d%s" % (host, port, path), timeout=timeout) as reply:
        return json.loads(reply.read().decode("utf-8", "replace"))


def is_debug_port(host, port, timeout=1.5):
    """The browser's /json/version (Chrome DevTools), or None."""
    try:
        info = http_json(host, port, "/json/version", timeout)
        return info if isinstance(info, dict) and ("Browser" in info or "Protocol-Version" in info) else None
    except Exception:
        return None


def port_open(host, port, timeout=0.35):
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


def own_address():
    probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        probe.connect(("10.255.255.255", 1))
        return probe.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        probe.close()


def find_tv(ports):
    """Looks for an open debugging port in this network (x.y.z.1-254) and returns (host, port, version)."""
    try:
        with open(MEMORY) as f:
            last = json.load(f)
        info = is_debug_port(last["host"], last["port"])
        if info:
            return last["host"], last["port"], info
    except Exception:
        pass
    me = own_address()
    if me.startswith("127."):
        return None
    base = me.rsplit(".", 1)[0]
    say("buscando la TV en %s.1-254 (puertos %s)…" % (base, ", ".join(map(str, ports))))
    hosts = ["%s.%d" % (base, i) for i in range(1, 255)]
    found = []

    def probe(host_port):
        host, port = host_port
        if port_open(host, port):
            info = is_debug_port(host, port)
            if info:
                found.append((host, port, info))

    with ThreadPoolExecutor(max_workers=96) as pool:
        list(pool.map(probe, [(h, p) for h in hosts for p in ports]))
    if not found:
        return None
    found.sort(key=lambda f: ports.index(f[1]))
    remember(found[0][0], found[0][1])
    return found[0]


def remember(host, port):
    try:
        with open(MEMORY, "w") as f:
            json.dump({"host": host, "port": port}, f)
    except OSError:
        pass


# ---- a small WebSocket client (RFC 6455): only what the DevTools protocol needs ----------------------------
class WebSocket(object):
    def __init__(self, url, timeout=10.0):
        m = re.match(r"wss?://([^/:]+)(?::(\d+))?(/.*)", url)
        if not m:
            raise ValueError("dirección de WebSocket rara: %s" % url)
        host, port, path = m.group(1), int(m.group(2) or 80), m.group(3)
        self.sock = socket.create_connection((host, port), timeout=timeout)
        key = base64.b64encode(os.urandom(16)).decode()
        # no Origin header: Chromium accepts DevTools clients without one
        request = ("GET %s HTTP/1.1\r\nHost: %s:%d\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                   "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n" % (path, host, port, key))
        self.sock.sendall(request.encode())
        head = b""
        while b"\r\n\r\n" not in head:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise ConnectionError("la TV cerró la conexión")
            head += chunk
        head, self.buffer = head.split(b"\r\n\r\n", 1)
        if b" 101 " not in head.split(b"\r\n")[0]:
            raise ConnectionError("la TV no aceptó la conexión: %s" % head.split(b"\r\n")[0].decode("latin-1"))
        self.lock = threading.Lock()

    def send(self, text):
        data = text.encode("utf-8")
        header = bytearray([0x81])
        n = len(data)
        if n < 126:
            header.append(0x80 | n)
        elif n < 65536:
            header.append(0x80 | 126)
            header += struct.pack(">H", n)
        else:
            header.append(0x80 | 127)
            header += struct.pack(">Q", n)
        mask = os.urandom(4)
        header += mask
        masked = bytearray(data)
        for i in range(n):
            masked[i] ^= mask[i % 4]
        with self.lock:
            self.sock.sendall(bytes(header) + bytes(masked))

    def _read(self, n):
        while len(self.buffer) < n:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise ConnectionError("la TV cerró la conexión")
            self.buffer += chunk
        data, self.buffer = self.buffer[:n], self.buffer[n:]
        return data

    def recv(self):
        """The next text message, or None when the connection closes."""
        message = b""
        while True:
            b1, b2 = self._read(2)
            opcode, length = b1 & 0x0F, b2 & 0x7F
            if length == 126:
                length = struct.unpack(">H", self._read(2))[0]
            elif length == 127:
                length = struct.unpack(">Q", self._read(8))[0]
            mask = self._read(4) if b2 & 0x80 else None
            data = bytearray(self._read(length))
            if mask:
                for i in range(length):
                    data[i] ^= mask[i % 4]
            if opcode == 0x8:
                return None
            if opcode == 0x9:                                   # ping
                with self.lock:
                    self.sock.sendall(bytes([0x8A, 0x80]) + os.urandom(4))
                continue
            if opcode == 0xA:
                continue
            message += bytes(data)
            if b1 & 0x80:
                return message.decode("utf-8", "replace")

    def close(self):
        try:
            self.sock.close()
        except OSError:
            pass


class DevTools(object):
    """One page of the TV, through its DevTools WebSocket."""

    def __init__(self, url, timeout=10.0):
        self.ws = WebSocket(url, timeout)
        self.next_id = 0
        self.waiting = {}
        self.events = []
        self.closed = threading.Event()
        self.ws.sock.settimeout(None)
        threading.Thread(target=self._reader, daemon=True).start()

    def _reader(self):
        try:
            while True:
                text = self.ws.recv()
                if text is None:
                    break
                msg = json.loads(text)
                if "id" in msg and msg["id"] in self.waiting:
                    slot = self.waiting[msg["id"]]
                    slot["reply"] = msg
                    slot["done"].set()
                else:
                    self.events.append(msg)
                    del self.events[:-50]
        except Exception:
            pass
        self.closed.set()
        for slot in list(self.waiting.values()):
            slot["done"].set()

    def call(self, method, params=None, timeout=15.0):
        self.next_id += 1
        slot = {"done": threading.Event(), "reply": None}
        self.waiting[self.next_id] = slot
        self.ws.send(json.dumps({"id": self.next_id, "method": method, "params": params or {}}))
        slot["done"].wait(timeout)
        self.waiting.pop(self.next_id, None)
        reply = slot["reply"]
        if reply is None:
            raise ConnectionError("la TV no contestó %s" % method)
        if "error" in reply:
            raise RuntimeError("%s: %s" % (method, reply["error"].get("message")))
        return reply.get("result", {})

    def evaluate(self, expression):
        result = self.call("Runtime.evaluate", {"expression": expression, "returnByValue": True})
        if result.get("exceptionDetails"):
            raise RuntimeError("error de JavaScript: %s" % result["exceptionDetails"].get("text"))
        return result.get("result", {}).get("value")

    def close(self):
        self.ws.close()


# ---- injecting ---------------------------------------------------------------------------------------------
def build_script(args):
    with open(SCRIPT, encoding="utf-8") as f:
        code = f.read()
    config = {"sponsorblock": not args.sin_sponsorblock, "categories": args.saltar, "quiet": args.silencio}
    if args.sb_api:
        config["sbApi"] = args.sb_api
    return "window.__vtConfig = %s;\n%s" % (json.dumps(config), code)


def socket_url(target, host, port):
    url = target.get("webSocketDebuggerUrl")
    if not url:
        return None
    # the TV may answer with its own name for itself (localhost): use the address we reached it on
    return re.sub(r"^ws://[^/]+", "ws://%s:%d" % (host, port), url)


class Injector(object):
    def __init__(self, host, port, args):
        self.host, self.port, self.args = host, port, args
        self.script = build_script(args)
        self.pattern = re.compile(args.patron)
        self.sessions = {}                  # target id -> DevTools kept open (keeps the script for reloads)
        self.stats = {}

    def targets(self):
        skip = ("service_worker", "worker", "shared_worker", "browser", "iframe")
        return [t for t in http_json(self.host, self.port, "/json") if t.get("type") not in skip]

    def check(self):
        """One look at the TV's pages: injects into every YouTube TV page that does not have the script yet."""
        alive = set()
        for target in self.targets():
            tid, url = target.get("id"), target.get("url", "")
            if self.args.agente_tv and re.match(r"^https?://(www\.|m\.)?youtube\.com/(?!tv)", url):
                self.to_tv(target)
                continue
            if not self.pattern.search(url):
                continue
            alive.add(tid)
            session = self.sessions.get(tid)
            if session is not None and not session.closed.is_set():
                self.report(tid, session)
                continue
            self.inject(target)
        for tid in list(self.sessions):
            if tid not in alive:
                self.sessions.pop(tid).close()

    def inject(self, target):
        url = socket_url(target, self.host, self.port)
        if not url:
            say("YouTube está abierto, pero otra herramienta ya está conectada a esa página (¿DevTools?)")
            return
        session = DevTools(url)
        try:
            had = session.evaluate("!!(window.__vt && window.__vt.version)")
            session.call("Page.enable")
            # the script also goes into every page YouTube loads from now on (while this connection lasts)
            try:
                session.call("Page.addScriptToEvaluateOnNewDocument", {"source": self.script})
            except RuntimeError:            # very old Chromium
                session.call("Page.addScriptToEvaluateOnLoad", {"scriptSource": self.script})
            self.sessions[target["id"]] = session
            if had:
                say("YouTube ya tenía VidaaTube: vuelvo a conectarme")
                return
            session.evaluate(self.script)
            if self.args.sin_recargar:
                say("listo: YouTube ya no tiene anuncios (%s)" % target.get("url"))
            else:
                # the page loaded before the script: reload it so the script is there from the first reply
                session.call("Page.reload", {"ignoreCache": False})
                say("listo: YouTube se recarga una vez y queda sin anuncios")
        except Exception:
            session.close()
            raise

    def report(self, tid, session):
        try:
            state = session.evaluate("window.__vt ? [window.__vt.ads, window.__vt.skipped, window.__vt.video] : null")
        except Exception:
            return
        if not state:
            # a page loaded without the script (it should come with every load while connected): put it in now
            try:
                if session.evaluate("document.readyState") in ("interactive", "complete"):
                    session.evaluate(self.script)
                    say("YouTube se recargó: VidaaTube vuelve a estar dentro")
            except Exception:
                pass
            return
        last = self.stats.get(tid)
        if state != last:
            self.stats[tid] = state
            ads, skipped, video = state
            say("anuncios quitados: %d · partes saltadas: %d%s" % (ads, skipped, (" · video " + video) if video else ""))

    def to_tv(self, target):
        """YouTube opened its phone or desktop version: ask again for the TV one, as a TV."""
        url = socket_url(target, self.host, self.port)
        if not url:
            return
        session = DevTools(url)
        try:
            try:
                session.call("Network.setUserAgentOverride", {"userAgent": TV_AGENT})
            except RuntimeError:
                session.call("Emulation.setUserAgentOverride", {"userAgent": TV_AGENT})
            session.call("Page.enable")
            session.call("Page.navigate", {"url": "https://www.youtube.com/tv"})
            say("YouTube abrió su versión normal: la pido como TV")
            self.sessions[target["id"] + ":ua"] = session      # the override lasts while this stays open
        except Exception:
            session.close()
            raise

    def run(self):
        say("esperando a que abras YouTube en la TV (%s:%d). Ctrl+C para salir." % (self.host, self.port))
        failures = 0
        while True:
            try:
                self.check()
                failures = 0
            except KeyboardInterrupt:
                raise
            except Exception as err:
                failures += 1
                if failures in (1, 10) or failures % 60 == 0:
                    say("no pude hablar con la TV (%s); sigo intentando" % err)
            if self.args.una_vez and self.sessions:
                return
            time.sleep(1.0)


# ---- diagnosis ---------------------------------------------------------------------------------------------
def diagnose(host, port, info, args):
    print()
    print("TV: %s, puerto de depuración %d" % (host, port))
    print("Navegador de la TV: %s" % info.get("Browser", "?"))
    print("User-Agent: %s" % info.get("User-Agent", "?"))
    print("Protocolo: %s" % info.get("Protocol-Version", "?"))
    try:
        targets = http_json(host, port, "/json")
    except Exception as err:
        print("No pude ver las páginas abiertas: %s" % err)
        return 1
    print("\nPáginas abiertas en la TV (%d):" % len(targets))
    youtube = None
    for t in targets:
        print("  - [%s] %s  %s" % (t.get("type"), (t.get("title") or "")[:50], t.get("url", "")[:100]))
        if re.search(args.patron, t.get("url", "")):
            youtube = t
    if not youtube:
        print("\nYouTube para TV no está abierto. Ábrelo (la app «YouTube sin anuncios» que instala VidaaTube, o la")
        print("app de YouTube de la TV) y vuelve a correr el diagnóstico.")
        return 0
    url = socket_url(youtube, host, port)
    if not url:
        print("\nYouTube está abierto pero otra herramienta está conectada a esa página.")
        return 1
    session = DevTools(url)
    try:
        print("\nYouTube para TV: %s" % youtube.get("url"))
        print("  JavaScript desde aquí: %s" % ("funciona" if session.evaluate("1 + 1") == 2 else "no contesta"))
        print("  Pantalla: %s" % session.evaluate("window.innerWidth + 'x' + window.innerHeight"))
        print("  User-Agent de la página: %s" % session.evaluate("navigator.userAgent"))
        print("  VidaaTube ya está dentro: %s" % ("sí" if session.evaluate("!!window.__vt") else "no"))
    finally:
        session.close()
    print("\nTodo listo para inyectar: corre  python bridge/inyector.py %s" % host)
    return 0


def main(argv=None):
    ap = argparse.ArgumentParser(description="YouTube para TV sin anuncios en VIDAA (por el puerto de depuración).")
    ap.add_argument("tv", nargs="?", help="la dirección IP de la TV (si no, la busca en tu red)")
    ap.add_argument("--puerto", type=int, help="el puerto de depuración (si no, prueba 9222, 9226, 9224…)")
    ap.add_argument("--diagnostico", action="store_true", help="revisa la TV y dice qué encontró, sin inyectar")
    ap.add_argument("--una-vez", action="store_true", help="inyecta una vez y termina")
    ap.add_argument("--sin-recargar", action="store_true", help="no recargar YouTube después de inyectar")
    ap.add_argument("--agente-tv", action="store_true",
                    help="si YouTube abre su versión normal, pedirla otra vez como TV")
    ap.add_argument("--saltar", default=",".join(SB_CATEGORIES),
                    help="categorías de SponsorBlock que se saltan (por defecto: %(default)s)")
    ap.add_argument("--sin-sponsorblock", action="store_true", help="no saltar nada con SponsorBlock")
    ap.add_argument("--silencio", action="store_true", help="sin avisos en la pantalla")
    ap.add_argument("--patron", default=YOUTUBE_TV, help=argparse.SUPPRESS)        # for the tests
    ap.add_argument("--sb-api", default="", help=argparse.SUPPRESS)                # for the tests
    args = ap.parse_args(argv)
    args.saltar = [c.strip() for c in args.saltar.split(",") if c.strip()]
    ports = [args.puerto] if args.puerto else PORTS

    found, told = None, False
    while True:
        if args.tv:
            for port in ports:
                info = is_debug_port(args.tv, port)
                if info:
                    found = (args.tv, port, info)
                    remember(args.tv, port)
                    break
        else:
            found = find_tv(ports)
        if found or args.diagnostico:
            break
        if not told:
            told = True
            if args.tv:
                say("La TV %s no tiene abierto el puerto de depuración (%s)." % (args.tv, ", ".join(map(str, ports))))
            else:
                say("No encontré ninguna TV con el puerto de depuración abierto en tu red.")
            say("¿Está prendida? Si nunca lo hiciste: en la TV, Navegador → hisense://debug → debug_on, y apágala y")
            say("préndela. Sigo buscando cada 15 segundos (Ctrl+C para salir).")
        try:
            time.sleep(15)
        except KeyboardInterrupt:
            return 2
    if not found:
        say("No encontré la TV: revisa que esté prendida, que el modo de depuración esté activo (hisense://debug →")
        say("debug_on) y que la dirección sea la de la TV (Configuración → Red).")
        return 2
    host, port, info = found
    say("TV encontrada: %s:%d (%s)" % (host, port, info.get("Browser", "navegador")))
    if args.diagnostico:
        return diagnose(host, port, info, args)
    try:
        Injector(host, port, args).run()
    except KeyboardInterrupt:
        print()
    return 0


if __name__ == "__main__":
    sys.exit(main())
