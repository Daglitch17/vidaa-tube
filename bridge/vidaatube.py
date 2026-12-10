#!/usr/bin/env python3
"""VidaaTube — puente para la TV.

Corre en una computadora de la misma red que la TV (Linux, Windows o macOS, Python 3.8+, sin instalar nada).
Sirve la app de la TV, le pide a YouTube los videos y le pasa a la TV el video sin anuncios.

  python3 bridge/vidaatube.py               # y abre en la TV la dirección que imprime
  python3 bridge/vidaatube.py --mock        # modo demo: datos y videos de prueba, sin internet
"""

import argparse
import os
import ssl
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from vt import server  # noqa: E402
from vt.net import Upstream  # noqa: E402


def main(argv=None):
    parser = argparse.ArgumentParser(description="Puente de VidaaTube para el navegador de la TV")
    parser.add_argument("--port", type=int, default=8787, help="puerto (8787)")
    parser.add_argument("--host", default="0.0.0.0", help="dirección donde escuchar (todas)")
    parser.add_argument("--app", default=os.path.join(os.path.dirname(HERE), "app"), help="carpeta de la app")
    parser.add_argument("--hl", default="es", help="idioma de YouTube (es)")
    parser.add_argument("--gl", default="MX", help="región de YouTube (MX)")
    parser.add_argument("--invidious", default="", help="instancia de Invidious de respaldo, p. ej. https://...")
    parser.add_argument("--logs", default=os.path.join(os.path.dirname(HERE), "logs"),
                        help="carpeta para los registros de la TV")
    parser.add_argument("--cuenta", default=os.path.join(os.path.dirname(HERE), "cuenta.json"),
                        help="dónde guardar la sesión de YouTube (cuenta.json)")
    parser.add_argument("--yt-dlp", dest="ytdlp", choices=("auto", "siempre", "no"), default="auto",
                        help="usar yt-dlp (si está instalado): auto = cuando YouTube rechace al puente")
    parser.add_argument("--cookies-navegador", dest="browser", default="",
                        help="usar tu sesión de YouTube de este navegador con yt-dlp: firefox, chrome, chromium, brave...")
    parser.add_argument("--cookies", default="", help="archivo cookies.txt de YouTube para yt-dlp")
    parser.add_argument("--mock", action="store_true", help="modo demo sin internet (datos y videos de prueba)")
    parser.add_argument("--quiet", action="store_true", help="no imprimir registros")
    parser.add_argument("--certificado", default="", help="certificado para https (ver bridge/https.sh)")
    parser.add_argument("--clave", default="", help="la clave privada del certificado")
    parser.add_argument("--pagina", default="", help="la copia de la app en internet a la que lleva /github "
                        "(por defecto %s)" % server.GITHUB_COPY)
    parser.add_argument("--inyectar", nargs="?", const="buscar", default="", metavar="IP_TV",
                        help="además, quitarle los anuncios a la app oficial de YouTube de la TV (ver bridge/inyector.py)")
    args = parser.parse_args(argv)

    if args.mock:
        from vt import mock
        upstream = mock.MockUpstream(os.path.join(os.path.dirname(HERE), ".mock-media"))
    else:
        upstream = Upstream()

    account_path = os.path.join(os.path.dirname(HERE), ".mock-media", "cuenta.json") if args.mock else args.cuenta
    bridge = server.Bridge(upstream, args.app, hl=args.hl, gl=args.gl, invidious=args.invidious,
                           log_dir=args.logs, quiet=args.quiet, mock=args.mock, account_path=account_path,
                           ytdlp_mode={"siempre": "always", "no": "never"}.get(args.ytdlp, "auto"),
                           cookies_file=args.cookies, cookies_browser=args.browser)
    try:
        httpd = server.make_server(bridge, args.host, args.port, args.certificado, args.clave)
    except (ssl.SSLError, FileNotFoundError) as err:
        print("No pude usar el certificado (%s): %s" % (args.certificado, err))
        return 1
    except OSError as err:
        print("No pude abrir el puerto %d: %s" % (args.port, err))
        print("¿Ya está corriendo el puente? Prueba con otro puerto: --port 8788")
        return 1
    bridge.github_copy = args.pagina
    ip = server.lan_ip()
    if httpd.tls:
        names = httpd.tls.names()
        bridge.lan_url = "https://%s:%d" % (names[0] if names else ip, args.port)
    else:
        bridge.lan_url = "http://%s:%d" % (ip, args.port)
    print("")
    print("  VidaaTube — puente %s%s" % (server.VERSION, "  (modo demo)" if args.mock else ""))
    print("  ---------------------------------------------")
    print("  En el navegador de la TV abre:   %s" % bridge.lan_url)
    if httpd.tls:
        print("  Desde GitHub, en la TV abre:     %s/github" % bridge.lan_url)
    else:
        print("  En esta computadora:             http://localhost:%d" % args.port)
    print("  Registros de la TV:              %s" % (bridge.log_file or "-"))
    if not args.mock:
        info = bridge.yt.ytdlp.describe()
        if not info["available"]:
            print("  yt-dlp:                          no instalado (recomendado: sudo pacman -S yt-dlp yt-dlp-ejs deno)")
        else:
            print("  yt-dlp:                          %s%s%s" % (
                info["version"], ", JavaScript: " + "/".join(info["js"]) if info["js"] else ", sin Deno ni Node (instala deno)",
                ", cookies de " + info["cookies"] if info["cookies"] else ""))
    if args.inyectar:
        import threading
        import inyector
        threading.Thread(target=inyector.main, args=([] if args.inyectar == "buscar" else [args.inyectar],),
                         daemon=True).start()
        print("  YouTube para TV sin anuncios:    inyector activo (abre «YouTube sin anuncios» en la TV)")
    print("  Ctrl+C para salir.")
    print("")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nAdiós.")
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
