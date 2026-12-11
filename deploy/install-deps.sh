#!/bin/bash
# Install the runtime dependencies on the Pi: npm install --omit=dev for the
# backend workspaces. No devDependencies, no typescript on the Pi (issue #1).
# Native modules (rpi-led-matrix) compile here, for ARM, via node-gyp.
#
# Skips the install when package.json/package-lock.json are unchanged since
# the last successful install (stamp file on the Pi). FORCE_INSTALL=1 forces it.
#
# Run after sync.sh (the Pi needs the current package files).

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${SCRIPT_DIR}/config.sh"

WS_ARGS=""
for w in $RUNTIME_WORKSPACES; do WS_ARGS="$WS_ARGS -w $w"; done

ssh ${SSH_OPTS} "${REMOTE_USER}@${REMOTE_HOST}" "
  set -e
  cd ${REMOTE_INSTALL_DIR}
  STAMP=.deps-stamp
  HASH=\$(cat package.json package-lock.json packages/*/package.json display/package.json Uschi/package.json | sha256sum | cut -d' ' -f1)
  if [ \"${FORCE_INSTALL:-0}\" != 1 ] && [ -d node_modules ] && [ \"\$(cat \$STAMP 2>/dev/null)\" = \"\$HASH\" ]; then
    echo 'dependencies unchanged, install skipped'
    exit 0
  fi
  npm install --omit=dev${WS_ARGS} --no-audit --no-fund
  echo \$HASH > \$STAMP
  echo 'runtime dependencies installed (--omit=dev)'
"
