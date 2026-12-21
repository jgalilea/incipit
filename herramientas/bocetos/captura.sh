#!/bin/sh
# Captura de pantalla de una página con Chromium sin interfaz.
# Uso: captura.sh archivo.html salida.png [ancho] [alto]
# Usa CHROME_HEADLESS si está definida; si no, el último chrome-headless-shell
# instalado por Playwright.
CHROME="${CHROME_HEADLESS:-$(ls -d ~/.cache/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell 2>/dev/null | sort | tail -1)}"
[ -x "$CHROME" ] || { echo "No encuentro chrome-headless-shell (npx playwright install chromium-headless-shell)" >&2; exit 1; }
"$CHROME" --no-sandbox --hide-scrollbars --virtual-time-budget=10000 --run-all-compositor-stages-before-draw \
  --window-size="${3:-1480},${4:-1060}" --screenshot="$2" "file://$(realpath "$1")" 2>/dev/null
