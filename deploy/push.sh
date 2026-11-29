#!/bin/bash
# The dev deploy loop in one command: sync sources, build on the Pi,
# restart the host when needed.
#
# Usage:
#   ./deploy/push.sh                 sync + build all backend workspaces + restart host
#   ./deploy/push.sh uschi-hud       sync + build just that workspace (no host restart)
#
# Host restart happens when uschi-cli is built (or when no workspace is
# given, because that includes uschi-cli). A pure display-project change
# does not need a host restart: switch the service off and on from the
# frontend and the child respawns from the fresh dist.
#
# Frontend: build it locally first (npm run build -w uschi-frontend); its
# dist ships with every sync (see config.sh) and the webserver serves it
# from <install root>/frontend/dist. No separate deploy target anymore.

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${SCRIPT_DIR}/config.sh"

BACKEND_WS="@uschi/renderer @uschi/shared display uschi-gui uschi-hud uschi-hudschool uschi-schimpfolino uschi-draw uschi-imageslider uschi-screensaver uschi-cli"

if [ "$#" -gt 0 ]; then
  WS="$*"
else
  WS="$BACKEND_WS"
fi

echo "== 1/3 syncing sources"
"${SCRIPT_DIR}/sync.sh"

echo "== 2/3 building on ${REMOTE_HOST}: ${WS}"
BUILD_ARGS=""
for w in $WS; do BUILD_ARGS="$BUILD_ARGS -w $w"; done
ssh ${SSH_OPTS} "${REMOTE_USER}@${REMOTE_HOST}" "cd ${REMOTE_INSTALL_DIR} && npm run build${BUILD_ARGS}"

RESTART=no
for w in $WS; do
  if [ "$w" = "uschi-cli" ] || [ "$#" -eq 0 ]; then RESTART=yes; fi
done

if [ "$RESTART" = "yes" ]; then
  echo "== 3/3 restarting ${SERVICE_NAME}"
  ssh ${SSH_OPTS} "${REMOTE_USER}@${REMOTE_HOST}" "sudo systemctl restart ${SERVICE_NAME}"
  sleep 3
  ssh ${SSH_OPTS} "${REMOTE_USER}@${REMOTE_HOST}" "systemctl is-active ${SERVICE_NAME}"
else
  echo "== 3/3 no host restart needed (uschi-cli unchanged) - switch the service from the frontend to respawn it"
fi
echo "Push done."
