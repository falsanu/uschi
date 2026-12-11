#!/bin/bash
# Uschi 2026 remote development configuration.
# Connection and deploy settings for the target Raspberry Pi "klaus".
# Used by setup-remote.sh and test-connection.sh; source it for custom commands.

# Raspberry Pi connection details (env-overridable defaults: export
# REMOTE_USER / REMOTE_HOST / REMOTE_PORT to target another device)
REMOTE_USER="${REMOTE_USER:-janfanslau}"
REMOTE_HOST="${REMOTE_HOST:-klaus.local}"
REMOTE_PORT="${REMOTE_PORT:-22}"

# Uschi installation directory on the Raspberry Pi
REMOTE_INSTALL_DIR="${REMOTE_INSTALL_DIR:-/opt/uschi2026}"

# Local project directory (default: the main checkout; override when
# deploying from a git worktree)
LOCAL_PROJECT_DIR="${LOCAL_PROJECT_DIR:-/Users/janfanslau/Documents/Code/Projekte/uschi}"

# SSH options: key auth only, fail fast, no prompts.
# Host keys go into the regular known_hosts (accepted once on first connect),
# unlike the old vibepuschi config which discarded them on every connect.
SSH_OPTS="-o BatchMode=yes -o ConnectTimeout=10 -o LogLevel=ERROR -p ${REMOTE_PORT}"

# Rsync options (Node project; excludes secrets and machine-specific state).
# NOTE: exclude patterns must NOT be quoted here — the variable is expanded
# unquoted by the consuming scripts, and embedded quotes would become part
# of the pattern. Patterns contain no spaces, so this is safe.
# dist/ is excluded from the source sync: every dist (backend workspaces and
# frontend) is a build product of the local machine and ships in a second,
# per-directory rsync with --delete (see DIST_DIRS and sync.sh), so stale
# files from an old build never linger on the Pi (issue #1).
# .env is deliberately NOT bulk-synced: it holds live secrets (Moonraker API
# key, published calendar URL) and must be pushed as a deliberate manual step.
# data/ is runtime-mutated state on the Pi (tasks/todos via the web API):
# a sync must never overwrite or delete it.
# data/ is runtime-mutated state on the Pi (tasks/todos via the web API):
# a sync must never overwrite or delete it. Anchored to the install root -
# an unanchored "data/" also swallowed display/data (lesson-plans.json,
# dictionary, the wordoftheday seed). The Pi's runtime caches in
# display/data (kidsnews.json, wordoftheday-cache.json, pixelgifs/) are
# safe without extra excludes: they exist only on the Pi, and rsync runs
# without --delete. ".git" matches both a checkout's .git directory and
# a worktree's .git file, so worktree deploys never leak it either.
# ios/ is the native iOS app's source (built and run from a Mac via
# Xcode/XcodeGen); it has no place in the Pi's deploy tree.
RSYNC_OPTS="-avz --progress --no-perms --no-owner --no-group \
--exclude=.git/ \
--exclude=.git \
--exclude=.worktrees/ \
--exclude=ios/ \
--exclude=node_modules/ \
--exclude=dist/ \
--exclude=tmp/ \
--exclude=/data/ \
--exclude=.env \
--exclude=*.log \
--exclude=.DS_Store \
--exclude=.yarn/ \
--exclude=*.swp \
--exclude=*.swo"

# Build products shipped by sync.sh, one rsync --delete per directory.
# The Pi never compiles TypeScript (issue #1): it only runs these. Order
# follows the build order (shared -> renderer -> display -> cli).
DIST_DIRS="packages/shared/dist packages/renderer/dist display/dist Uschi/dist frontend/dist"

# Workspaces the Pi needs at runtime: installed there with --omit=dev.
# Native modules (rpi-led-matrix) still compile on the Pi during that
# install, since they must be built for ARM; that is node-gyp, not tsc.
RUNTIME_WORKSPACES="@uschi/shared @uschi/renderer uschi-display uschi-cli"

# Service name (future systemd unit for the uschi host process, Step 1)
SERVICE_NAME="uschi2026"
