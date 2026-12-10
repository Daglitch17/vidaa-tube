"""The bridge on https, as a copy of the app on GitHub Pages needs it: the certificate, the headers a page on the
internet needs to reach a device at home, a renewed certificate taken without restarting, and a plain http
request on the https port not breaking anything."""
import json
import os
import shutil
import socket
import ssl
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

import pytest  # noqa: E402

from vt import server  # noqa: E402
from vt.mock import MockUpstream  # noqa: E402

MEDIA = os.path.join(os.path.dirname(os.path.dirname(HERE)), ".mock-media")
pytestmark = pytest.mark.skipif(not shutil.which("openssl"), reason="hace falta openssl para crear certificados")


def make_cert(folder, name, tag):
    cert, key = os.path.join(folder, "certificado.pem"), os.path.join(folder, "clave.pem")
    subprocess.run(["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1",
                    "-nodes", "-days", "2", "-subj", "/CN=%s/O=%s" % (name, tag), "-addext",
                    "subjectAltName=DNS:%s" % name, "-keyout", key + ".new", "-out", cert + ".new"],
                   check=True, capture_output=True)
    os.replace(key + ".new", key)
    os.replace(cert + ".new", cert)
    return cert, key


def peer_org(port):
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    with socket.create_connection(("127.0.0.1", port)) as raw:
        with ctx.wrap_socket(raw, server_hostname="vt.example") as tls:
            der = tls.getpeercert(binary_form=True)
    pem = ssl.DER_cert_to_PEM_cert(der)
    out = subprocess.run(["openssl", "x509", "-noout", "-subject"], input=pem, capture_output=True, text=True).stdout
    return out.strip()


def test_https_bridge(tmp_path):
    up = MockUpstream(MEDIA)
    assert up.media.ensure(), up.media.error
    app = tmp_path / "app"
    app.mkdir()
    (app / "index.html").write_text("<!doctype html><title>t</title>")
    cert, key = make_cert(str(tmp_path), "vt.example", "primero")
    bridge = server.Bridge(up, str(app), quiet=True, mock=True)
    httpd = server.make_server(bridge, "127.0.0.1", 0, cert, key)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    assert httpd.tls.names() == ["vt.example"]
    ctx = ssl.create_default_context(cafile=cert)
    ctx.check_hostname = False
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPSHandler(context=ctx))
    base = "https://127.0.0.1:%d" % port
    try:
        # a plain http request on the https port fails for that client only
        with socket.create_connection(("127.0.0.1", port)) as raw:
            raw.sendall(b"GET /api/status HTTP/1.1\r\nHost: x\r\n\r\n")
            raw.settimeout(5)
            try:
                raw.recv(100)
            except OSError:
                pass

        reply = opener.open(base + "/api/status")
        status = json.loads(reply.read())
        assert status["https"] is True and status["bridge"]
        assert reply.headers["Access-Control-Allow-Origin"] == "*"
        assert reply.headers["Access-Control-Allow-Private-Network"] == "true"

        # the preflight a page on the internet sends before asking a device at home
        req = urllib.request.Request(base + "/api/video?id=mockVid0007", method="OPTIONS",
                                     headers={"Origin": "https://daglitch17.github.io",
                                              "Access-Control-Request-Method": "GET",
                                              "Access-Control-Request-Private-Network": "true"})
        pre = opener.open(req)
        assert pre.status == 204 and pre.headers["Access-Control-Allow-Private-Network"] == "true"

        # the video bytes, with ranges, also on https
        info = json.loads(opener.open(base + "/api/video?id=mockVid0007").read())
        assert info["dash"]
        req = urllib.request.Request(base + "/vp/mockVid0007/136", headers={"Range": "bytes=0-99"})
        part = opener.open(req)
        assert part.status == 206 and len(part.read()) == 100

        # /github: the copy on GitHub, set to use this bridge
        class NoRedirect(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *a, **k):
                return None
        bare = urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPSHandler(context=ctx),
                                           NoRedirect())
        try:
            bare.open(base + "/github")
            location = ""
        except urllib.error.HTTPError as err:
            location = err.headers["Location"]
        assert location == "https://daglitch17.github.io/vidaa-tube/?bridge=https://127.0.0.1:%d" % port

        # a renewed certificate is used without restarting the bridge
        assert "primero" in peer_org(port)
        time.sleep(1.1)                                  # a new modification time
        make_cert(str(tmp_path), "vt.example", "renovado")
        httpd.tls.checked = 0                            # instead of waiting the minute between checks
        assert "renovado" in peer_org(port)
    finally:
        httpd.shutdown()
        httpd.server_close()
