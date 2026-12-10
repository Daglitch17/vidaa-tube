#!/usr/bin/env bash
# VidaaTube — https para el puente de tu casa, para abrir la app desde GitHub (https://daglitch17.github.io/vidaa-tube/)
# y que la Raspberry solo pase los videos.
#
# Una página en https solo puede hablar con un puente en https, y eso pide un nombre y un certificado de verdad:
#   - un subdominio gratis de DuckDNS que apunta a la IP de la Raspberry DENTRO de tu casa (nadie de afuera llega),
#   - un certificado gratis de Let's Encrypt, comprobado por DNS (no se abre ningún puerto hacia internet),
#     que acme.sh renueva solo; el puente toma el nuevo sin reiniciarse.
#
#   bash ~/vidaa-tube/bridge/https.sh TU-SUBDOMINIO TU-TOKEN       (los dos de duckdns.org; sin sudo)
set -euo pipefail

SUB="${1:-}"
TOKEN="${2:-}"
if [ -z "$SUB" ] || [ -z "$TOKEN" ]; then
  echo "Uso:  bash ~/vidaa-tube/bridge/https.sh TU-SUBDOMINIO TU-TOKEN"
  echo "Los dos salen de https://www.duckdns.org (entra con tu cuenta de Google o GitHub y crea un subdominio)."
  exit 1
fi
if [ "$(id -u)" -eq 0 ]; then
  echo "Córrelo sin sudo, con tu usuario: él lo pide cuando hace falta."
  exit 1
fi
SUB="${SUB%.duckdns.org}"
NAME="$SUB.duckdns.org"
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CERTS="$REPO/certs"
ACME="$HOME/.acme.sh/acme.sh"
PORT=8787
IP="$(hostname -I | awk '{print $1}')"

echo "== 1/6  Lo que hace falta (curl, cron)"
if ! command -v curl >/dev/null || ! command -v crontab >/dev/null; then
  sudo apt-get update -qq && sudo apt-get install -y -qq curl cron
fi

echo "== 2/6  DuckDNS: $NAME → $IP (la Raspberry en tu casa)"
REPLY_DD="$(curl -fsS "https://www.duckdns.org/update?domains=$SUB&token=$TOKEN&ip=$IP" || true)"
if [ "$REPLY_DD" != "OK" ]; then
  echo "DuckDNS no aceptó el cambio (respondió: ${REPLY_DD:-nada}). Revisa el subdominio y el token en duckdns.org."
  exit 1
fi
# if the Raspberry's address changes, the name follows it: a minute after it starts, and every 30 minutes
UPDATE="curl -fsS \"https://www.duckdns.org/update?domains=$SUB&token=$TOKEN&ip=\$(hostname -I | cut -d' ' -f1)\" >/dev/null 2>&1"
( crontab -l 2>/dev/null | grep -v '# vidaatube-duckdns' || true
  echo "@reboot sleep 60 && $UPDATE # vidaatube-duckdns"
  echo "*/30 * * * * $UPDATE # vidaatube-duckdns"
) | crontab -

echo "== 3/6  acme.sh (pide y renueva el certificado)"
if [ ! -x "$ACME" ]; then
  curl -fsSL https://get.acme.sh | sh -s
fi
"$ACME" --set-default-ca --server letsencrypt >/dev/null

echo "== 4/6  El certificado de Let's Encrypt para $NAME (tarda unos 2 minutos)"
export DuckDNS_Token="$TOKEN"
set +e
# RSA, not the default ECDSA: its chain is the shortest one to ISRG Root X1, the root that even old TV browsers trust
"$ACME" --issue --dns dns_duckdns -d "$NAME" --server letsencrypt --dnssleep 90 --keylength 2048
RC=$?
set -e
# 2 = it already had a valid one
if [ "$RC" -ne 0 ] && [ "$RC" -ne 2 ]; then
  echo "No se pudo obtener el certificado (lo de arriba dice por qué). Vuelve a intentarlo en unos minutos."
  exit 1
fi
mkdir -p "$CERTS"
chmod 700 "$CERTS"
# an ECDSA one from an earlier run would put itself back here when renewed: out of the renewal list
"$ACME" --remove -d "$NAME" --ecc >/dev/null 2>&1 || true
"$ACME" --install-cert -d "$NAME" --key-file "$CERTS/clave.pem" --fullchain-file "$CERTS/certificado.pem"
chmod 600 "$CERTS/clave.pem"

echo "== 5/6  El puente, ahora con https"
sudo bash "$REPO/bridge/servicio.sh" -- --certificado "$CERTS/certificado.pem" --clave "$CERTS/clave.pem"

echo "== 6/6  Revisando"
sleep 2
if ! getent hosts "$NAME" | grep -q "$IP"; then
  echo "Aviso: en esta red, $NAME todavía no lleva a $IP."
  echo "  Puede tardar unos minutos. Si sigue así, tu módem bloquea los nombres de internet que apuntan a tu casa:"
  echo "  en la TV pon el DNS a mano (Configuración → Red → DNS: 1.1.1.1)."
elif curl -fsS --max-time 10 "https://$NAME:$PORT/api/status" >/dev/null; then
  echo "Todo bien: https://$NAME:$PORT responde con su certificado."
else
  echo "Aviso: el nombre ya lleva a la Raspberry, pero el puente no respondió por https. Mira:"
  echo "  journalctl -u vidaatube -n 30 --no-pager"
fi
echo
echo "En la TV abre https://daglitch17.github.io/vidaa-tube/ y en Ajustes › Dirección del puente escribe:"
echo "  https://$NAME:$PORT"
