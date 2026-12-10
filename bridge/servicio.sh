#!/usr/bin/env bash
# VidaaTube — deja el puente corriendo siempre, también después de apagar y prender (Raspberry Pi o cualquier Linux
# con systemd). Lo arranca con tu usuario, desde esta carpeta, y lo vuelve a arrancar si se cae.
#
#   sudo bash bridge/servicio.sh              instala y arranca el servicio "vidaatube"
#   sudo bash bridge/servicio.sh quitar       lo detiene y lo quita
#   sudo bash bridge/servicio.sh -- --cookies /home/pi/cookies.txt     opciones extra para el puente
#
# Si existe ~/vidaatube-env (el entorno con yt-dlp de la guía) usa su Python; si no, el python3 del sistema.
set -euo pipefail

UNIT=/etc/systemd/system/vidaatube.service
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
USER_NAME="${SUDO_USER:-$(id -un)}"
HOME_DIR="$(getent passwd "$USER_NAME" | cut -d: -f6)"
DRY="${VT_DRY:-}"            # VT_DRY=1: solo muestra el servicio, no toca nada (para las pruebas)

if [ "${1:-}" = "quitar" ]; then
  [ -n "$DRY" ] && { echo "quitaría $UNIT"; exit 0; }
  systemctl disable --now vidaatube 2>/dev/null || true
  rm -f "$UNIT"
  systemctl daemon-reload
  echo "Listo: el puente ya no arranca solo."
  exit 0
fi

EXTRA=()
if [ "${1:-}" = "--" ]; then shift; EXTRA=("$@"); fi

if [ -z "$DRY" ] && [ "$(id -u)" -ne 0 ]; then
  echo "Córrelo con sudo:  sudo bash bridge/servicio.sh"
  exit 1
fi
if [ "$USER_NAME" = "root" ] && [ -z "$DRY" ]; then
  echo "Córrelo con sudo desde tu usuario (no como root directamente): el puente no debe correr como root."
  exit 1
fi

PY="python3"
if [ -x "$HOME_DIR/vidaatube-env/bin/python" ]; then
  PY="$HOME_DIR/vidaatube-env/bin/python"
fi
PY_PATH="$(command -v "$PY" || echo "$PY")"

ARGS="--port 8787"
for a in "${EXTRA[@]+"${EXTRA[@]}"}"; do
  a="${a//%/%%}"                                   # systemd reads % as its own
  if [[ "$a" =~ [[:space:]] ]]; then ARGS="$ARGS \"$a\""; else ARGS="$ARGS $a"; fi
done

SERVICE="[Unit]
Description=VidaaTube (puente para la TV)
Wants=network-online.target
After=network-online.target

[Service]
User=$USER_NAME
WorkingDirectory=$REPO
Environment=PATH=$HOME_DIR/vidaatube-env/bin:$HOME_DIR/.deno/bin:$HOME_DIR/.local/bin:/usr/local/bin:/usr/bin:/bin
Environment=PYTHONUNBUFFERED=1
ExecStart=$PY_PATH $REPO/bridge/vidaatube.py $ARGS
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
"

if [ -n "$DRY" ]; then
  printf '%s' "$SERVICE"
  exit 0
fi

printf '%s' "$SERVICE" > "$UNIT"
systemctl daemon-reload
systemctl enable --now vidaatube
START="$(date '+%Y-%m-%d %H:%M:%S')"
systemctl restart vidaatube                 # when it was already running: take the new options
sleep 4
echo
if systemctl is-active --quiet vidaatube; then
  echo "Listo: el puente corre solo, también después de reiniciar."
  # the bridge itself prints where to open it (http, or https with the certificate's name)
  journalctl -u vidaatube --since "$START" --no-pager -o cat 2>/dev/null | grep -E "En el navegador|Desde GitHub|yt-dlp:" || true
  echo "Ver qué hace:   journalctl -u vidaatube -f"
  echo "Reiniciarlo:    sudo systemctl restart vidaatube"
else
  echo "El servicio no arrancó. Mira por qué con:  journalctl -u vidaatube -n 50"
  exit 1
fi
