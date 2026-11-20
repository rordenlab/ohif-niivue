#!/bin/sh
# OHIF dev server under /ohif/ with the rig's landing page (landing/index.html) at /.
# Port: OHIF_PORT (default 3100). e2e scripts then take RIG_URL=http://localhost:$OHIF_PORT/ohif.
set -e
RIG=$(cd "$(dirname "$0")/.." && pwd)
cd "$RIG/viewers/platform/app"
PUBLIC_URL=/ohif/ RIG_LANDING="$RIG/landing" APP_CONFIG=config/niivue4ohif.js OHIF_PORT=${OHIF_PORT:-3100} \
  exec npx -y pnpm@12.8.1 run dev
