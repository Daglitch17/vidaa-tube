#!/usr/bin/env python3
"""VidaaTube — instalador para el menú de apps de VIDAA (para usar el control con flechas, sin cursor).

El navegador de VIDAA maneja las páginas con un cursor; una app del menú corre en el WebView de apps y recibe
las flechas del control. Este instalador hace lo que hacen otros proyectos para VIDAA (la técnica que documenta
weinzii/vidaa-edge y que usa stremio-vidaa-tv), escrito desde cero:

  1. Un DNS que responde "vidaahub.com" con la IP de esta computadora y reenvía todo lo demás.
  2. Una página HTTPS en https://vidaahub.com (certificado propio): en ese dominio la TV permite usar sus
     funciones de instalación.
  3. La página agrega VidaaTube a la lista de apps de la TV (websdk/Appinfo.json). Antes guarda una copia
     de esa lista en esta computadora y nunca la sobrescribe si no la pudo leer.

Uso (necesita permisos de administrador por los puertos 53, 80 y 443):

  sudo python bridge/instalar.py

Después de instalar, regresa el DNS de la TV a automático, apaga y desconecta la TV 10 s, y deja corriendo el
puente (python bridge/vidaatube.py) cada vez que uses la app.
"""

import argparse
import datetime
import http.server
import json
import os
import shutil
import socket
import ssl
import struct
import subprocess
import sys
import tempfile
import threading

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DOMAIN = "vidaahub.com"
BACKUPS = os.path.join(ROOT, "respaldos-tv")


def lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def upstream_dns():
    servers = []
    try:
        with open("/etc/resolv.conf") as fh:
            for line in fh:
                parts = line.split()
                if len(parts) >= 2 and parts[0] == "nameserver" and ":" not in parts[1]:
                    servers.append(parts[1])
    except OSError:
        pass
    return servers + ["1.1.1.1", "8.8.8.8"]


# -- DNS -----------------------------------------------------------------------------------------------------------

def question(data):
    """(name, qtype, end of the question) of a query's first question."""
    labels, i = [], 12
    while i < len(data):
        n = data[i]
        if n == 0:
            i += 1
            break
        labels.append(data[i + 1:i + 1 + n].decode("ascii", "replace"))
        i += 1 + n
    if i + 4 > len(data):
        return None, None, None
    qtype = struct.unpack("!H", data[i:i + 2])[0]
    return ".".join(labels).lower(), qtype, i + 4


def answer(data, end, ip):
    """A reply with one A record (ip), or none when ip is None."""
    header = data[:2] + b"\x81\x80" + data[4:6] + struct.pack("!HHH", 1 if ip else 0, 0, 0)
    body = data[12:end]
    if ip:
        body += b"\xc0\x0c" + struct.pack("!HHIH", 1, 1, 60, 4) + socket.inet_aton(ip)
    return header + body


def dns_server(bind_ip, spoof_ip, log):
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.bind((bind_ip, 53))
    servers = upstream_dns()
    log("DNS en %s:53 (reenvía a %s)" % (bind_ip, servers[0]))
    while True:
        try:
            data, addr = sock.recvfrom(1024)
        except OSError:
            continue
        name, qtype, end = question(data) if len(data) > 12 else (None, None, None)
        if name and (name == DOMAIN or name.endswith("." + DOMAIN)):
            sock.sendto(answer(data, end, spoof_ip if qtype == 1 else None), addr)
            if qtype == 1:
                log("DNS  %s pidió %s -> %s" % (addr[0], name, spoof_ip))
            continue
        for server in servers:
            up = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            up.settimeout(2.5)
            try:
                up.sendto(data, (server, 53))
                reply, _ = up.recvfrom(4096)
                sock.sendto(reply, addr)
                break
            except OSError:
                continue
            finally:
                up.close()


# -- HTTPS ---------------------------------------------------------------------------------------------------------

def make_cert(folder):
    openssl = shutil.which("openssl")
    if not openssl:
        sys.exit("Falta openssl (en CachyOS: sudo pacman -S openssl).")
    cert, key = os.path.join(folder, "cert.pem"), os.path.join(folder, "key.pem")
    base = [openssl, "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "30",
            "-keyout", key, "-out", cert, "-subj", "/CN=" + DOMAIN]
    try:
        subprocess.run(base + ["-addext", "subjectAltName=DNS:%s,DNS:*.%s" % (DOMAIN, DOMAIN)],
                       check=True, capture_output=True)
    except subprocess.CalledProcessError:
        subprocess.run(base, check=True, capture_output=True)   # old openssl without -addext
    return cert, key


class Installer(http.server.BaseHTTPRequestHandler):
    page = ""
    log = print

    def log_message(self, fmt, *args):
        pass

    def send(self, status, body, ctype="text/plain; charset=utf-8"):
        data = body.encode("utf-8") if isinstance(body, str) else body
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path = self.path.split("?")[0]
        if path in ("/", "/index.html"):
            self.log("WEB  %s abrió el instalador" % self.client_address[0])
            return self.send(200, self.page, "text/html; charset=utf-8")
        if path == "/icon.png":
            with open(os.path.join(ROOT, "app", "img", "icon.png"), "rb") as fh:
                return self.send(200, fh.read(), "image/png")
        if path == "/respaldo":
            files = sorted(f for f in os.listdir(BACKUPS) if f.endswith(".json")) if os.path.isdir(BACKUPS) else []
            if not files:
                return self.send(404, "sin respaldo")
            with open(os.path.join(BACKUPS, files[0]), "rb") as fh:   # the oldest: the list before any install
                return self.send(200, fh.read(), "application/json")
        return self.send(404, "no existe")

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(min(length, 4 * 1024 * 1024)).decode("utf-8", "replace")
        if self.path == "/respaldo":
            os.makedirs(BACKUPS, exist_ok=True)
            name = os.path.join(BACKUPS, "Appinfo-%s.json" % datetime.datetime.now().strftime("%Y%m%d-%H%M%S"))
            with open(name, "w", encoding="utf-8") as fh:
                fh.write(body)
            self.log("WEB  respaldo de la lista de apps de la TV guardado en %s" % name)
            return self.send(200, "ok")
        if self.path == "/log":
            self.log("TV   " + body[:3000])
            return self.send(200, "ok")
        return self.send(404, "no existe")


class Redirect(http.server.BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def do_GET(self):
        self.send_response(302)
        self.send_header("Location", "https://%s/" % DOMAIN)
        self.send_header("Content-Length", "0")
        self.end_headers()


def main():
    ap = argparse.ArgumentParser(description="Instala VidaaTube en el menú de apps de una TV VIDAA")
    ap.add_argument("--ip", default="", help="IP de esta computadora en la red (se detecta sola)")
    ap.add_argument("--puerto-puente", type=int, default=8787, help="puerto del puente (8787)")
    ap.add_argument("--app-url", default="", help="dirección de la app (por defecto http://IP:8787/)")
    args = ap.parse_args()

    ip = args.ip or lan_ip()
    app_url = args.app_url or "http://%s:%d/" % (ip, args.puerto_puente)
    lock = threading.Lock()

    def log(msg):
        with lock:
            print(msg, flush=True)

    with open(os.path.join(HERE, "installer", "index.html"), encoding="utf-8") as fh:
        page = fh.read()
    Installer.page = (page.replace("__APP_URL__", app_url)
                          .replace("__ICON_URL__", app_url.rstrip("/") + "/img/icon.png"))
    Installer.log = staticmethod(log)

    try:
        threading.Thread(target=dns_server, args=(ip, ip, log), daemon=True).start()
        http80 = http.server.ThreadingHTTPServer((ip, 80), Redirect)
        https = http.server.ThreadingHTTPServer((ip, 443), Installer)
    except PermissionError:
        sys.exit("Necesito permisos de administrador: sudo python bridge/instalar.py")
    except OSError as err:
        sys.exit("No pude abrir un puerto (%s). ¿Hay otro DNS o servidor web en esta computadora?" % err)

    folder = tempfile.mkdtemp(prefix="vidaatube-cert-")
    cert, key = make_cert(folder)
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(cert, key)
    https.socket = ctx.wrap_socket(https.socket, server_side=True)
    threading.Thread(target=http80.serve_forever, daemon=True).start()

    print("""
  VidaaTube — instalador
  ---------------------------------------------------------------
  La app quedará apuntando a:  %s

  1. En el proyector: Ajustes > Red > Configuración de red > DNS manual: %s
  2. Abre el Navegador y entra a:  https://%s
     (acepta el aviso del certificado: es el de esta computadora)
  3. Elige "Instalar VidaaTube".
  4. Regresa el DNS a automático, apaga el proyector y desconéctalo 10 s.
     VidaaTube aparece al final de la lista de apps.

  Deja corriendo el puente (python bridge/vidaatube.py) para usarla.
  Ctrl+C para cerrar el instalador.
""" % (app_url, ip, DOMAIN), flush=True)
    try:
        https.serve_forever()
    except KeyboardInterrupt:
        print("\nInstalador cerrado. Recuerda regresar el DNS del proyector a automático.")
    finally:
        shutil.rmtree(folder, ignore_errors=True)


if __name__ == "__main__":
    main()
