# Remote development: the target Pi "klaus"

Connection, deploy, and verification tooling for the 2026 migration target.
Everything here was verified green on 2026-11-29.

## Connection details

| Setting     | Value                                    |
| ----------- | ---------------------------------------- |
| Host        | `klaus.local` (mDNS)                     |
| User        | `janfanslau` (key auth, no password)     |
| Port        | 22                                       |
| Install dir | `/opt/uschi2026` (created, owned by user) |
| Service     | `uschi2026` (systemd unit, created in Step 1) |

## Verified facts about klaus (2026-11-29)

- Raspberry Pi 4 Model B Rev 1.2, aarch64, Debian 12 (bookworm) — **64-bit, no reflash needed**
- 3.7 GiB RAM, essentially idle
- Node: not installed yet (Step 1 installs Node 26 arm64)
- `janfanslau` has passwordless sudo and is in the `gpio`, `i2c`, `spi` groups — LED matrix work needs no permission fixes
- Old `vibepuschi` installs and backups live in `/opt` — untouched, none of our business

klaus is the migration target per decision on 2026-11-29 (was: Pi 5).
The first-light flicker gate (ADR-0001) is fully in force: klaus is a 64-bit
device, and 64-bit flicker behavior is unproven.

## Files

- `config.sh` — all settings, env-overridable defaults (`REMOTE_HOST`, `REMOTE_USER`, `REMOTE_PORT`, `REMOTE_INSTALL_DIR`, `LOCAL_PROJECT_DIR`). Source it for custom SSH/rsync commands.
- `setup-remote.sh` — one-time: creates `/opt/uschi2026` on klaus (idempotent).
- `bootstrap-pi.sh` — full fresh-Pi setup: Node 26, apt deps (build-essential,
  python3, libavdevice-dev, ...), install root, local build + sync, runtime deps
  on the Pi, video-viewer from source, systemd unit. The reproducible version
  of everything this README describes.
- `build-local.sh` — builds every dist the Pi runs on the dev machine
  (`@uschi/shared`, `@uschi/renderer`, `uschi-display`, `uschi-cli`, frontend).
  `--backend` skips the frontend. A failing build stops before anything ships.
- `sync.sh` — rsync the sources (never `.env`, `node_modules`), then each
  locally built `dist/` from `DIST_DIRS` with `--delete`. Refuses to run when
  a dist is missing.
- `install-deps.sh` — `npm install --omit=dev` for the backend workspaces on
  the Pi, only when `package.json`/`package-lock.json` changed since the last
  install (stamp file `.deps-stamp` on the Pi; `FORCE_INSTALL=1` forces it).
- `push.sh` — the dev loop in one command: build locally + sync + runtime deps
  + restart the host when `uschi-cli` changed. Usage: `./deploy/push.sh [workspace ...]`.

The Pi never compiles TypeScript (issue #1, ADR-0012): no `tsc`, no
devDependencies there. The only compiling on the Pi is node-gyp building the
native `rpi-led-matrix` addon for ARM during `npm install`.
- `test-connection.sh` — the gate. Run before any deploy and after any
  network/config change. Exit code 0 = all green. Checks: SSH reachability,
  key auth, device facts (model/arch/RAM/node), install dir existence and
  writability, a write round-trip, and an rsync dry run with the real exclude set.

## What syncs and what never does

A deploy pushes the repo to `/opt/uschi2026` — currently 612 files, ~69.5 MB
(about 49 MB of that is the five duplicate font trees; Step 4 collapses them).

Never synced, deliberately:

- `.env` — holds live secrets (Moonraker API key, published calendar URL,
  Spotify refresh token). Push
  it as an explicit manual `scp` step when the remote needs it. Never bulk-synced.
- `node_modules/`, `tmp/` — the Pi installs its own runtime deps (`--omit=dev`).
  `dist/` is not part of the source sync either: it ships in its own pass,
  built locally (see `sync.sh`).
- `data/` (repo root) — runtime-mutated state on the Pi: `tasks.json` /
  `watchface.json` / `pixelgifs-query.json` (written via the web API) and
  `mistral-tokens.json` (issue #47: the Mistral token ledger the display
  child's MistralClient writes after every chat call; `/api/status` and the
  status module read it - it only ever exists on the Pi). A sync must never
  overwrite or delete it.
- runtime caches in `display/data/` (`kidsnews.json`, `wordoftheday-cache.json`,
  `pixelgifs/`) — exist only on the Pi; rsync runs without `--delete`, and the
  files are gitignored, so a sync never touches them (see `deploy/config.sh`).
- `.git/`, `.yarn/`, logs, `.DS_Store`, swap files.

## Audio for the voice loop (#2)

The Pi's onboard audio is off for good (ADR-0011: hardware pulsing of the
LED matrix and `snd_bcm2835` exclude each other), so the 3.5 mm jack is
dead. Speaker and microphone go over **USB**: a USB sound card (klaus:
C-Media "Unitek Y-247A", ALSA card id `Device`, playback + mic in) with
an active speaker and a mic on its jacks, or a USB conference speaker.
Uschi picks the first USB card automatically (`plughw:CARD=<id>,DEV=0`);
`USCHI_AUDIO_DEVICE` / `USCHI_MIC_DEVICE` override it. The ALSA default is
HDMI and is never used.

Volume is the card's mixer, not Uschi's: `amixer -c Device sset Speaker 70%`
and `amixer -c Device sset Mic 60%` (capture); `sudo alsactl store` keeps
it across reboots.

The optional wake word needs openWakeWord in a venv: `deploy/install-voice.sh`.

## Differences from the old vibepuschi config

- Host keys go to the regular `known_hosts` (accepted once) instead of
  `StrictHostKeyChecking=no` with `UserKnownHostsFile=/dev/null`, which silently
  discarded the host key on every connect.
- `BatchMode=yes` — scripts fail fast instead of hanging on a password prompt.
- Exclude patterns in `RSYNC_OPTS` are UNQUOTED on purpose: the variable is
  expanded unquoted by the scripts, so embedded quotes would become part of the
  rsync pattern and silently exclude nothing (this exact bug shipped briefly
  and would have synced 169,000 node_modules files).

## Step 1 state on klaus (2026-11-29)

Everything software-side of Step 1 (issue #7) is done and smoke-tested. All of it
survives a reboot: the service is enabled via systemd.

- Node v26.13.1 (official arm64 tarball) in `/usr/local/lib/nodejs`, symlinked
  into `/usr/local/bin`; `sudo setcap cap_sys_nice=eip` applied to the node
  binary — the matrix lib's own remedy for non-root timing/flicker degradation
  (the C++ lib explicitly warns: non-root "will seriously mess with color
  stability and flicker")
- Repo deployed to `/opt/uschi2026`; all 8 projects `npm install`ed
  (rpi-led-matrix 1.15 compiled natively per project) and built — every child
  the ServiceManager spawns has a dist for the first time in repo history
- Frontend served from `/opt/uschi2026/frontend/dist` (inside the one root;
  the webserver's static path, overridable via FRONTEND_DIST)
- `.env` pushed deliberately to `/opt/uschi2026/Uschi/.env` (host WorkingDirectory);
  `IMAGE_FOLDER` and `VIDEO_FILE` adapted to the klaus layout, everything else
  carried over from the Pi 3 values
- `uschi2026.service` installed, enabled, running; status checks:
  `systemctl status uschi2026`, `journalctl -u uschi2026 -f`
- Software smoke (no panels attached): port 3000 serves the frontend (200);
  `/startservice/hud` switches children and the host survives; the Hud child
  fetches live data (openligaDB matchday); `POST /message` round-trips

Known, expected observations during smoke (filed findings, not new problems):
- `/message` returns success even for services that cannot receive it (#14)
- The matrix lib runs its refresh loop with no panels attached; nothing is
  visible, nothing crashes

## Power finding (flicker gate, 2026-11-29)

The bench power supply cannot deliver full-white current: solid-white at
brightness 100 flickers heavily, at 50 a little, at 25 almost calm; solid black
is perfectly calm. Flicker tracks current draw, not timing. Consequences:

- Video runs capped at brightness 40 (LED_BRIGHTNESS env, default 40 in the
  VideoService) — the only service that ran at 100; the Node services draw
  content at 20
- The real fix for full brightness is the dedicated LED power supply from the
  shopping list (24,576 LEDs "need a lot of watts") once the full rig is built
- Faint periodic scan lines on solid-color fields at low brightness are a known
  FM6126A trait (cosmetic); `--led-pwm-dither-bits` is the knob if it ever
  matters
- video-viewer carries `setcap cap_sys_nice=eip` (same as node) and runs with
  `--led-slowdown-gpio=4` (same as the Node services)

Remaining for Step 1 (human, hardware): attach the LED panels to klaus, then
the first-light flicker gate — every service, at least 1 minute each, human eye
verdict. Per ADR-0001, 64-bit flicker behavior is unproven; flicker = stop.

## Next steps on klaus (Step 1, issue #7)

1. ~~Install Node 26 arm64~~ done
2. ~~Repo, installs, builds~~ done
3. ~~systemd unit uschi2026~~ done
4. First-light flicker gate — attach panels, then human eye, every service,
   at least 1 minute each
