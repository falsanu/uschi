#!/bin/bash
# Bootstrap a fresh Raspberry Pi as an Uschi target (the "one root" layout).
#
# Prereqs on the Pi: 64-bit Raspberry Pi OS / Debian, a user with sudo,
# SSH key auth from the dev machine (test with deploy/test-connection.sh).
#
# Everything ends up under ONE root (/opt/uschi2026 by default, see
# config.sh): the repo incl. the built frontend, the video-viewer binary,
# the node install, and the uschi2026 systemd service.
#
# Run from the dev machine:
#   ./deploy/bootstrap-pi.sh
#
# What this does NOT do (deliberately):
# - later deploys          -> ./deploy/push.sh
# - push the real .env     -> deliberate manual scp (secrets, see config.sh)

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${SCRIPT_DIR}/config.sh"

REMOTE="${REMOTE_USER}@${REMOTE_HOST}"
NODE_VERSION="26.13.1"

step() { echo; echo "== $1"; }

# build-essential + python3: node-gyp compiles rpi-led-matrix for ARM during
# npm install. That is the only compiling the Pi does: TypeScript is built
# on the dev machine (issue #1).
step "1/7 build tools and video dependencies"
ssh ${SSH_OPTS} "${REMOTE}" 'sudo apt-get update -qq && sudo apt-get install -y -qq build-essential python3 pkg-config libavcodec-dev libavformat-dev libswscale-dev libavdevice-dev > /dev/null && echo "apt deps ok"'

step "2/7 Node ${NODE_VERSION} arm64"
ssh ${SSH_OPTS} "${REMOTE}" "
  if node --version 2>/dev/null | grep -q ${NODE_VERSION}; then
    echo \"node ${NODE_VERSION} already installed\"
  else
    cd /tmp
    curl -fsSLO https://nodejs.org/dist/latest-v26.x/node-${NODE_VERSION}-linux-arm64.tar.xz
    curl -fsSL https://nodejs.org/dist/latest-v26.x/SHASUMS256.txt | grep node-${NODE_VERSION}-linux-arm64.tar.xz | sha256sum -c -
    sudo mkdir -p /usr/local/lib/nodejs
    sudo tar -xJf node-${NODE_VERSION}-linux-arm64.tar.xz -C /usr/local/lib/nodejs
    for b in node npm npx corepack; do sudo ln -sf /usr/local/lib/nodejs/node-${NODE_VERSION}-linux-arm64/bin/\$b /usr/local/bin/\$b; done
    rm node-${NODE_VERSION}-linux-arm64.tar.xz
    echo \"installed: \$(node --version)\"
  fi
  sudo setcap cap_sys_nice=eip /usr/local/lib/nodejs/node-${NODE_VERSION}-linux-arm64/bin/node
  echo \"setcap applied (non-root matrix timing)\"
"

step "3/7 install root ${REMOTE_INSTALL_DIR}"
"${SCRIPT_DIR}/setup-remote.sh"

step "4/7 build locally, sync sources and dist"
"${SCRIPT_DIR}/build-local.sh"
"${SCRIPT_DIR}/sync.sh"

step "5/7 runtime dependencies on the Pi (npm install --omit=dev, no tsc)"
FORCE_INSTALL=1 "${SCRIPT_DIR}/install-deps.sh"

step "6/7 video-viewer from source"
ssh ${SSH_OPTS} "${REMOTE}" '
  if [ -x /opt/uschi2026/Video/video-viewer ]; then
    echo "video-viewer already present"
  else
    rm -rf /tmp/rpi-rgb-led-matrix
    git clone --depth 1 https://github.com/hzeller/rpi-rgb-led-matrix.git /tmp/rpi-rgb-led-matrix
    make -C /tmp/rpi-rgb-led-matrix > /dev/null
    make -C /tmp/rpi-rgb-led-matrix/utils video-viewer > /dev/null
    cp /tmp/rpi-rgb-led-matrix/utils/video-viewer /opt/uschi2026/Video/video-viewer
    chmod +x /opt/uschi2026/Video/video-viewer
    rm -rf /tmp/rpi-rgb-led-matrix
    echo "video-viewer built"
  fi
  # the viewer drops root after the hardware init and runs as daemon (#75):
  # the Video folder and its files must be readable for it
  chmod 755 /opt/uschi2026/Video
'

step "7/7 systemd service ${SERVICE_NAME}"
# Hardware pulsing (ADR-0011) conflicts with the onboard audio driver:
# dtparam=audio=off alone did not stop snd_bcm2835 loading on klaus,
# the blacklist does. Takes effect after the next reboot.
ssh ${SSH_OPTS} "${REMOTE}" "sudo sed -i 's/^dtparam=audio=on\$/dtparam=audio=off/' /boot/firmware/config.txt && echo 'blacklist snd_bcm2835' | sudo tee /etc/modprobe.d/blacklist-rgb-matrix.conf > /dev/null && echo 'onboard audio off (reboot needed)'"
ssh ${SSH_OPTS} "${REMOTE}" "sudo install -m 644 ${REMOTE_INSTALL_DIR}/deploy/uschi2026.service /etc/systemd/system/${SERVICE_NAME}.service && sudo systemctl daemon-reload && sudo systemctl enable ${SERVICE_NAME} && echo 'service installed and enabled'"

step "Done. Next:"
echo "  1. scp the real .env to ${REMOTE_INSTALL_DIR}/.env (secrets - deliberate manual step)"
echo "  2. reboot the Pi (onboard audio off), the service starts on boot"
echo "  3. human flicker gate at the panel (ADR-0001) before trusting the rig"
