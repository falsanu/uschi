#!/bin/bash
# The dev deploy loop in one command: build locally, sync sources and dist,
# install runtime deps on the Pi if they changed, restart the host.
# The Pi never compiles TypeScript (issue #1).
#
# Usage:
#   ./deploy/push.sh                 build all (backend + frontend) + sync + restart host
#   ./deploy/push.sh uschi-display   build just that workspace + sync (no host restart)
#
# Host restart happens when uschi-cli is built (or when no workspace is
# given, because that includes uschi-cli). A pure display change does not
# need a host restart: switch the service off and on from the frontend and
# the child respawns from the fresh dist.
#
# Every sync ships ALL dist directories (config.sh DIST_DIRS) as they are
# in the local checkout; a workspace argument only narrows what gets rebuilt.

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${SCRIPT_DIR}/config.sh"

echo "== 1/4 building locally"
if [ "$#" -gt 0 ]; then
  BUILD_ARGS=""
  for w in "$@"; do BUILD_ARGS="$BUILD_ARGS -w $w"; done
  (cd "${LOCAL_PROJECT_DIR}" && npm run build${BUILD_ARGS})
else
  "${SCRIPT_DIR}/build-local.sh"
fi

echo "== 2/4 syncing sources and dist"
"${SCRIPT_DIR}/sync.sh"

echo "== 3/4 runtime dependencies on ${REMOTE_HOST}"
"${SCRIPT_DIR}/install-deps.sh"

RESTART=no
if [ "$#" -eq 0 ]; then RESTART=yes; fi
for w in "$@"; do
  if [ "$w" = "uschi-cli" ] || [ "$w" = "Uschi" ]; then RESTART=yes; fi
done

if [ "$RESTART" = "yes" ]; then
  echo "== 4/4 restarting ${SERVICE_NAME}"
  ssh ${SSH_OPTS} "${REMOTE_USER}@${REMOTE_HOST}" "sudo systemctl restart ${SERVICE_NAME}"
  sleep 3
  ssh ${SSH_OPTS} "${REMOTE_USER}@${REMOTE_HOST}" "systemctl is-active ${SERVICE_NAME}"
else
  echo "== 4/4 no host restart needed (uschi-cli unchanged) - switch the service from the frontend to respawn it"
fi
echo "Push done."
