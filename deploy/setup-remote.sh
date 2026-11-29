#!/bin/bash
# One-time setup: create the install directory on the target Pi.
# Safe to re-run (mkdir -p).

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${SCRIPT_DIR}/config.sh"

echo "Creating ${REMOTE_INSTALL_DIR} on ${REMOTE_USER}@${REMOTE_HOST} ..."
ssh ${SSH_OPTS} "${REMOTE_USER}@${REMOTE_HOST}" \
  "sudo mkdir -p ${REMOTE_INSTALL_DIR} && sudo chown ${REMOTE_USER}:${REMOTE_USER} ${REMOTE_INSTALL_DIR}"

echo "Done. Verify with: ${SCRIPT_DIR}/test-connection.sh"
