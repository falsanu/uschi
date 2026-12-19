#!/bin/bash
# Optional (issue #2): install openWakeWord on the Pi for the voice loop's
# wake word. Creates a Python venv at ${REMOTE_INSTALL_DIR}/.venv-voice
# (outside every synced folder, so deploys never touch it). Only needed
# for USCHI_WAKEWORD_MODEL - push-to-talk works without it.
#
# Afterwards, in the Pi's .env (backup first, ADR-0010):
#   USCHI_WAKEWORD_PYTHON=${REMOTE_INSTALL_DIR}/.venv-voice/bin/python
#   USCHI_WAKEWORD_MODEL=<path to .onnx, or a pre-trained name like hey_jarvis>

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${SCRIPT_DIR}/config.sh"

ssh ${SSH_OPTS} "${REMOTE_USER}@${REMOTE_HOST}" "
  set -e
  cd ${REMOTE_INSTALL_DIR}
  [ -x .venv-voice/bin/python ] || python3 -m venv .venv-voice
  .venv-voice/bin/pip install -q --upgrade pip
  .venv-voice/bin/pip install -q openwakeword
  .venv-voice/bin/python -c 'import openwakeword, onnxruntime; print(\"openwakeword ready, onnxruntime\", onnxruntime.__version__)'
"
