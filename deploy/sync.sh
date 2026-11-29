#!/bin/bash
# Deploy the repo to the target Pi. Run from anywhere; uses config.sh.
# Excludes secrets and build state (see config.sh): .env never syncs.

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${SCRIPT_DIR}/config.sh"

echo "Syncing ${LOCAL_PROJECT_DIR}/ -> ${REMOTE_USER}@${REMOTE_HOST}:${REMOTE_INSTALL_DIR}/"
rsync ${RSYNC_OPTS} "${LOCAL_PROJECT_DIR}/" "${REMOTE_USER}@${REMOTE_HOST}:${REMOTE_INSTALL_DIR}/"
echo "Sync done."
