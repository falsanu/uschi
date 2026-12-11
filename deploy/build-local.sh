#!/bin/bash
# Build every dist the Pi runs, on this machine (issue #1: no tsc on the Pi).
#
# Usage:
#   ./deploy/build-local.sh            backend workspaces + frontend
#   ./deploy/build-local.sh --backend  backend workspaces only
#
# Order matters: display and uschi-cli compile against the .d.ts files of
# @uschi/shared and @uschi/renderer, so those build first. Any failing
# build stops the script before anything ships.

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${SCRIPT_DIR}/config.sh"

BUILD_ARGS=""
for w in $RUNTIME_WORKSPACES; do BUILD_ARGS="$BUILD_ARGS -w $w"; done
if [ "${1:-}" != "--backend" ]; then BUILD_ARGS="$BUILD_ARGS -w uschi-frontend"; fi

cd "${LOCAL_PROJECT_DIR}"
echo "Building locally:${BUILD_ARGS//-w /}"
npm run build${BUILD_ARGS} > "${TMPDIR:-/tmp}/uschi-build.log" 2>&1 || {
  echo "Build failed, nothing shipped. Log:" >&2
  tail -40 "${TMPDIR:-/tmp}/uschi-build.log" >&2
  exit 1
}

for d in $DIST_DIRS; do
  if [ "${1:-}" = "--backend" ] && [ "$d" = "frontend/dist" ]; then continue; fi
  [ -d "$d" ] || { echo "Missing build output: $d" >&2; exit 1; }
done
echo "Build done."
