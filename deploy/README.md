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

- `config.sh` — all settings. Source it for custom SSH/rsync commands.
- `setup-remote.sh` — one-time: creates `/opt/uschi2026` on klaus (idempotent).
- `test-connection.sh` — the gate. Run before any deploy and after any
  network/config change. Exit code 0 = all green. Checks: SSH reachability,
  key auth, device facts (model/arch/RAM/node), install dir existence and
  writability, a write round-trip, and an rsync dry run with the real exclude set.

## What syncs and what never does

A deploy pushes the repo to `/opt/uschi2026` — currently 612 files, ~69.5 MB
(about 49 MB of that is the five duplicate font trees; Step 4 collapses them).

Never synced, deliberately:

- `.env` — holds live secrets (OctoPrint key, published calendar URL). Push it
  as an explicit manual `scp` step when the remote needs it. Never bulk-synced.
- `node_modules/`, `dist/`, `tmp/` — buildable state; the Pi builds its own.
- `.git/`, `.yarn/`, logs, `.DS_Store`, swap files.

## Differences from the old vibepuschi config

- Host keys go to the regular `known_hosts` (accepted once) instead of
  `StrictHostKeyChecking=no` with `UserKnownHostsFile=/dev/null`, which silently
  discarded the host key on every connect.
- `BatchMode=yes` — scripts fail fast instead of hanging on a password prompt.
- Exclude patterns in `RSYNC_OPTS` are UNQUOTED on purpose: the variable is
  expanded unquoted by the scripts, so embedded quotes would become part of the
  rsync pattern and silently exclude nothing (this exact bug shipped briefly
  and would have synced 169,000 node_modules files).

## Next steps on klaus (Step 1, issue #7)

1. Install Node 26 arm64 (nvm or dist tarball), pin `.nvmrc`
2. Repo to `/opt/uschi2026`, per-project install with forced native bumps
   (canvas ^3 arm64 prebuilt, rpi-led-matrix ^1.15 node-gyp build)
3. systemd unit `uschi2026` for the host process
4. First-light flicker gate — human eye, every service, at least 1 minute each
