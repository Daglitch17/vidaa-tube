#!/usr/bin/env bash
# VidaaTube — revisa el puente en la Raspberry y dice qué falla.
#   bash ~/vidaa-tube/bridge/revisar.sh
set -u

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CERT="$REPO/certs/certificado.pem"
PORT=8787
IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
ok()   { echo "  ✓ $*"; }
bad()  { echo "  ✗ $*"; PROBLEMS=$((PROBLEMS + 1)); }
PROBLEMS=0

echo "VidaaTube — revisión del puente ($(date '+%Y-%m-%d %H:%M'))"
echo "  IP de la Raspberry: ${IP:-ninguna}"
[ -n "$IP" ] || bad "la Raspberry no tiene red: revisa el cable o el Wi-Fi"

echo "Servicio"
if systemctl is-active --quiet vidaatube 2>/dev/null; then
  ok "el puente está corriendo"
else
  bad "el puente no está corriendo ($(systemctl is-active vidaatube 2>/dev/null))"
fi
if systemctl is-enabled --quiet vidaatube 2>/dev/null; then
  ok "arranca solo al prender"
else
  bad "no arranca solo: corre otra vez bridge/https.sh"
fi

echo "Certificado (https)"
NAME=""
if [ -f "$CERT" ]; then
  NAME="$(openssl x509 -in "$CERT" -noout -ext subjectAltName 2>/dev/null | grep -o 'DNS:[^,]*' | head -n1 | cut -d: -f2)"
  END="$(openssl x509 -in "$CERT" -noout -enddate 2>/dev/null | cut -d= -f2)"
  if openssl x509 -in "$CERT" -noout -checkend 0 >/dev/null 2>&1; then
    ok "certificado de $NAME, vence $END"
  else
    bad "el certificado venció ($END): corre otra vez bridge/https.sh"
  fi
  if systemctl cat vidaatube 2>/dev/null | grep -q -- "--certificado"; then
    ok "el puente usa https"
  else
    bad "el puente no usa el certificado: corre otra vez bridge/https.sh"
  fi
else
  bad "no hay certificado: corre bridge/https.sh con tu subdominio y token"
fi

if [ -n "$NAME" ]; then
  echo "Nombre"
  RESOLVED="$(getent hosts "$NAME" | awk '{print $1}' | head -n1)"
  if [ "$RESOLVED" = "$IP" ]; then
    ok "$NAME lleva a esta Raspberry ($IP)"
  else
    bad "$NAME lleva a ${RESOLVED:-ninguna parte}, no a $IP: corre otra vez bridge/https.sh"
  fi
  if crontab -l 2>/dev/null | grep -q "vidaatube-duckdns"; then
    ok "DuckDNS se actualiza solo"
  else
    bad "DuckDNS no se actualiza solo: corre otra vez bridge/https.sh"
  fi
fi

echo "Respuesta"
URL="https://${NAME:-127.0.0.1}:$PORT/api/status"
if [ -n "$NAME" ] && STATUS="$(curl -fsS --max-time 10 "$URL" 2>&1)"; then
  ok "responde en https://$NAME:$PORT"
  case "$STATUS" in
    *'"js": []'*) bad "yt-dlp no encuentra deno: ~/vidaatube-env/bin/pip install -U \"yt-dlp[default]\" deno" ;;
    *'"available": true'*) ok "yt-dlp listo (para cuando YouTube pide confirmar que no eres un bot)" ;;
    *) bad "yt-dlp no está instalado: ~/vidaatube-env/bin/pip install -U \"yt-dlp[default]\" deno" ;;
  esac
elif curl -fsSk --max-time 10 "https://127.0.0.1:$PORT/api/status" >/dev/null 2>&1; then
  bad "responde en la Raspberry, pero no con su nombre: ${STATUS%%$'\n'*}"
elif curl -fsS --max-time 10 "http://127.0.0.1:$PORT/api/status" >/dev/null 2>&1; then
  bad "responde, pero sin https: corre otra vez bridge/https.sh"
else
  bad "el puente no responde"
fi

echo "Últimos mensajes del puente"
sudo journalctl -u vidaatube -n 15 --no-pager -o cat 2>/dev/null | sed 's/^/    /'

echo
if [ "$PROBLEMS" -eq 0 ]; then
  echo "Todo bien. En la TV, Ajustes › Fuente de videos › Dirección del puente: https://$NAME:$PORT"
else
  echo "$PROBLEMS cosa(s) por arreglar (las marcadas con ✗)."
fi
