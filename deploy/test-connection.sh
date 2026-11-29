#!/bin/bash
# Verify the connection to the target Pi and the deploy setup.
# Exit code 0 = all checks green. Run this before any deploy or after
# any network/config change.

set -u
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${SCRIPT_DIR}/config.sh"

REMOTE="${REMOTE_USER}@${REMOTE_HOST}"
fail=0

ok()  { echo "  OK    $1"; }
bad() { echo "  FAIL  $1"; fail=1; }

echo "== 1. SSH connection to ${REMOTE}"
if ssh ${SSH_OPTS} "${REMOTE}" 'true' 2>/dev/null; then
  ok "reachable, key auth works"
else
  bad "cannot connect (is klaus awake? is your key authorized?)"
  echo "Aborting further checks."
  exit 1
fi

echo "== 2. Device facts"
ssh ${SSH_OPTS} "${REMOTE}" '
  printf "  model:    "; cat /proc/device-tree/model 2>/dev/null | tr -d "\0"; echo
  printf "  arch:     "; uname -m
  printf "  os:       "; grep PRETTY_NAME /etc/os-release | cut -d\" -f2
  printf "  memory:   "; free -h | awk "/^Speicher|^Mem/ {print \$2, \"total\"}"
  printf "  node:     "; node --version 2>/dev/null || echo "not installed"
  printf "  gpio/spi/i2c groups: "; id -nG | tr " " "\n" | grep -E "^(gpio|spi|i2c)$" | tr "\n" " " || echo "MISSING"; echo
'

echo "== 3. Install directory ${REMOTE_INSTALL_DIR}"
if ssh ${SSH_OPTS} "${REMOTE}" "test -d ${REMOTE_INSTALL_DIR}"; then
  ok "exists"
else
  bad "missing — run ${SCRIPT_DIR}/setup-remote.sh"
fi
if ssh ${SSH_OPTS} "${REMOTE}" "test -w ${REMOTE_INSTALL_DIR}"; then
  ok "writable by ${REMOTE_USER}"
else
  bad "not writable by ${REMOTE_USER} — chown it (see setup-remote.sh)"
fi

echo "== 4. Write round-trip"
if ssh ${SSH_OPTS} "${REMOTE}" "touch ${REMOTE_INSTALL_DIR}/.uschi-write-test && rm ${REMOTE_INSTALL_DIR}/.uschi-write-test" 2>/dev/null; then
  ok "can create and delete files"
else
  bad "write test failed"
fi

echo "== 5. Rsync dry run (local repo -> ${REMOTE_INSTALL_DIR})"
if [ ! -d "${LOCAL_PROJECT_DIR}" ]; then
  bad "LOCAL_PROJECT_DIR does not exist locally: ${LOCAL_PROJECT_DIR}"
else
  if rsync --dry-run ${RSYNC_OPTS} "${LOCAL_PROJECT_DIR}/" "${REMOTE}:${REMOTE_INSTALL_DIR}/" > /dev/null 2>&1; then
    ok "dry run clean ($(LC_ALL=C rsync --dry-run ${RSYNC_OPTS} --stats "${LOCAL_PROJECT_DIR}/" "${REMOTE}:${REMOTE_INSTALL_DIR}/" 2>/dev/null | awk '/^Number of files transferred:/ {print $NF}') files to transfer)"
  else
    bad "rsync dry run failed"
  fi
fi

echo
if [ "$fail" -eq 0 ]; then
  echo "RESULT: all checks green."
else
  echo "RESULT: failures above."
fi
exit "$fail"
