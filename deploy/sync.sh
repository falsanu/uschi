#!/bin/bash
# Deploy the repo to the target Pi. Run from anywhere; uses config.sh.
# Excludes secrets and build state (see config.sh): .env never syncs.
#
# Two passes:
#   1. sources (no dist/, no node_modules/, no .env), never --delete
#   2. each locally built dist in DIST_DIRS, with --delete so a removed
#      file (e.g. an oclif command) disappears on the Pi too
# Build first (./deploy/build-local.sh, or use ./deploy/push.sh): this
# script ships whatever dist the local checkout has and refuses to run
# if one is missing.

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${SCRIPT_DIR}/config.sh"

for d in $DIST_DIRS; do
  [ -d "${LOCAL_PROJECT_DIR}/${d}" ] || {
    echo "Missing ${d}: run ./deploy/build-local.sh first" >&2
    exit 1
  }
done

echo "Syncing ${LOCAL_PROJECT_DIR}/ -> ${REMOTE_USER}@${REMOTE_HOST}:${REMOTE_INSTALL_DIR}/"
rsync ${RSYNC_OPTS} "${LOCAL_PROJECT_DIR}/" "${REMOTE_USER}@${REMOTE_HOST}:${REMOTE_INSTALL_DIR}/"

echo "Syncing build output (dist, --delete)"
for d in $DIST_DIRS; do
  rsync -az --delete --no-perms --no-owner --no-group --exclude=.DS_Store \
    -e "ssh ${SSH_OPTS}" \
    "${LOCAL_PROJECT_DIR}/${d}/" "${REMOTE_USER}@${REMOTE_HOST}:${REMOTE_INSTALL_DIR}/${d}/"
  echo "  ${d}"
done
echo "Sync done."
