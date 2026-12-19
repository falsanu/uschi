# Setup Uschi

For development you need to install the whole thing locally and on a raspberry pi. Then, you can sync from your local computer to Uschi (on raspberry). You probably need to update some config files.

## Raspberry Pi Installation
- Install Raspberry Pi via [raspberry Pi Imager](https://www.raspberrypi.com/software/)
- OS: `Raspberry Pi OS Lite (64Bit)`


### Install matrix (driver) needs on Raspberry Pi

```
git clone https://github.com/hzeller/rpi-rgb-led-matrix.git /tmp/rpi-rgb-led-matrix
cd /tmp/rpi-rgb-led-matrix/utils
sudo apt-get update
sudo apt-get install pkg-config libavcodec-dev libavformat-dev libswscale-dev libavdevice-dev
make video-viewer
mv video-viewer /opt/uschi2026/Video
rm -rf /tmp/rpi-rgb-led-matrix
```

Further and better documentation you can find on @hzeller's documentation page: https://github.com/hzeller/rpi-rgb-led-matrix?tab=readme-ov-file


# LED-Panel setup

- Connect the controller board with pi
- Setup LEDs to 2 parallel and three chained panels
- Power LEDs from LED power supply
- Power Raspberry via controller board from LED power supply

## 3D-Prints

I printed some parts to hold the LED-Panels together and created some kind of a foot. Feel free to modify these files for your needs.

- [LED-Panel-Connector-v2](3DPrint/LED-Panel-Connector-v2.stl)
- [LED-Stand-v1](<3DPrint/LED-Stand v1.stl>)

Big shoutout to Adobe for the personal use policy of [Fusion360](https://www.autodesk.com/products/fusion-360/personal)


# Development Setup

This repo is an npm workspace monorepo (see the root `package.json`). The
workspaces: `@uschi/renderer` and `@uschi/shared` (shared building blocks),
`uschi-display` (the one display child), `uschi-cli` (the host) and
`uschi-frontend`.

## Local machine

- Node 26 (see `.nvmrc`; recommend [nvm](https://github.com/nvm-sh/nvm))
- `git clone https://github.com/falsanu/uschi`
- `npm install --ignore-scripts` - IMPORTANT on macOS: the rpi-led-matrix
  native module targets Linux GPIO and cannot build on a Mac. On the Pi,
  install WITHOUT this flag.
- `npm run check` - builds every workspace (your smoke gate before pushing)
- Frontend dev: `npm run dev -w uschi-frontend` (vite, talks to the Pi in dev)

## The dev loop: get your changes onto the Pi

All deploy tooling lives in `deploy/` (connection details in `deploy/config.sh`).

```
./deploy/push.sh                # sync all sources, build all backend workspaces, restart host
./deploy/push.sh display        # sync, build just that workspace (no host restart)
```

- `push.sh` syncs via rsync (never syncs `.env`, `node_modules`, `dist` - except
  `frontend/dist`, which ships from your local build), runs
  `npm run build -w <workspace>` ON the Pi (TypeScript compiles there), and
  restarts the `uschi2026` service only when the host (`uschi-cli`) changed.
- If you changed only a display program: switch that service off and on
  from the frontend - the child respawns from the fresh dist.
- Frontend changes: build locally (`npm run build -w uschi-frontend`) and
  run `./deploy/push.sh` (or just `./deploy/sync.sh`) - the webserver serves
  the frontend from `<install root>/frontend/dist`.
- For a completely fresh Pi: `./deploy/bootstrap-pi.sh` does everything
  (Node 26, apt deps, install root, sync, build, video-viewer, systemd).
- After network/config changes, `./deploy/test-connection.sh` verifies the
  whole path (SSH, install dir, write test, rsync dry run).

**Attention:** The old `sync.config.json` / nodemon file-watcher flow is
retired; `deploy/sync.sh` (used by push.sh) replaces it.



## Management

[Uschi](../Uschi) (`uschi-cli`)
This tool is the Dispatcher, running as a service on the Pi. It is the host
process: it starts the webserver (frontend, API, socket.io) and spawns exactly
one display program at a time as a child process.

Uschi reads a single environment file at the repo root: `/opt/uschi2026/.env`
- `cp .env.sample .env` (from the repo root)
- `vim .env`
- **Never commit or rsync the real .env** - it holds live secrets (Moonraker
  API key, published calendar URL). push.sh excludes it; push it deliberately
  with scp when the Pi needs it.

```bash
FLUIDD_URL=http://IP-OF-PRINTER:7125
# MOONRAKER_API_KEY=YOURMOONRAKERAPIKEY (optional; only sent when set)
# WEBCAM_URL=http://IP-OF-PRINTER/server/files/camera/monitor.jpg (optional override; webcam discovers it via FLUIDD_URL)
BVG_STATIONS="900140017 900141506"
IMAGE_FOLDER="/absolute/path/on/raspberry/with/trailing/slash/"
PIXEL_GIF_FOLDER="/absolute/path/on/raspberry/with/trailing/slash/"
# Giphy fill for pixelgifs (optional; without a key it plays the local folder):
# GIPHY_API_KEY=yourgiphyapikey
# GIPHY_QUERY=pixel art
CALENDAR_URL=url_to_ical
VIDEO_FILE="/absolute/path/to/video.mp4"
# Joke of the day (optional; without JOKE_URL the module uses the free
# witzapi.de API, with display/data/jokes.json as the local fallback):
# JOKE_URL=https://witzapi.de/api/joke/?limit=10
# Footer ticker, one per module (NEWS_FOOTER_<MODULE>=<feed-url>):
# NEWS_FOOTER_HUD=https://www.tagesschau.de/xml/rss2/
# NEWS_FOOTER_SOCCER=https://newsfeed.kicker.de/news/bundesliga
# Status footer (issue #57): live fluidd + washing + unifi one-liners
# instead of news, e.g. STATUS_FOOTER_SCHOOL=fluidd,washing,unifi
# (known sources: fluidd, washing, unifi, team; the unifi line is always
# visible when configured, issue #29; team = the live score of
# SOCCER_FAVORITE_TEAM while its bl1/bl2 match runs, issue #102).
# Custom HUDs pick the same sources in the HUD editor. The NEWS feed under the same
# module becomes the idle fallthrough; kids news wins over both.
# STATUS_FOOTER_SCHOOL=fluidd,washing,unifi
# UniFi module (issue #29): network overview of the UniFi OS console.
# Create an API key in the Network application settings (read-only
# local user is enough); registered only when both are set.
# UNIFI_HOST=your-unifi-console
# UNIFI_API_KEY=yourunifiapikey
# Optional:
# PORT=3000
# Display shown when the host starts; uses the frontend route names
# (hud, hudschool, soccer, bvg, fluidd, webcam, spotify, washing, unifi,
# unifidetail, lava, campfire, newsticker, kidsnews, imageslider,
# pixelgifs, screensaver, schimpfolino, jokeoftheday, draw, video).
# The startup display from the /huds page wins over this (#58).
# Default: draw
# START_SERVICE=hudschool
```

To find corresponding BVG_Stations check: https://v6.bvg.transport.rest/getting-started.html

## Custom HUDs (issue #58)

Define own rotations in the web UI at **`/huds`**: which modules rotate
(each with its own seconds), which footer the HUD shows (news feed,
kids news, status one-liners or none), and which display comes up
after boot. The HUDs are startable from the web frontend, the iOS app
and the macOS menu bar; the startup display configured there wins over
`START_SERVICE` (the env stays the fallback).

Everything persists in `data/huds.json` on the Pi (deploy-excluded,
like the tasks store) and is served by the webserver:

- `GET /api/huds` - list + startup (used by the apps)
- `POST /api/huds`, `PUT /api/huds/:id`, `DELETE /api/huds/:id` - CRUD
- `PUT /api/startup` - set/clear the startup route
- `GET /startservice/hud/<id>` - start a HUD like any other service

Each HUD runs as its own route `hud/<id>`; the built-in `hud` route
stays untouched and is the fallback when the file is missing or
broken. Saving takes effect at the next activation - "Aktivieren"
starts the HUD immediately (a re-activation of the running HUD flips
briefly through the status route so fresh edits show up). Editing is
web-only by design; the apps just start.

## Washing machine (Home Connect, issue #56)

The `washing` module shows the Siemens washer-dryer's program, remaining
time and progress on the matrix (fluidd-style) and takes a hud slot
while a program runs. It talks to the official Home Connect cloud API -
read-only, it never sends control commands - over one long-lived SSE
event stream instead of polling (ADR-0009). One-time setup, ~10
minutes:

The scope follows the appliance TYPE from the Home Connect API, not
the marketing category: the WD14U512 is a washer-dryer, so the scope is
`WasherDryer-Monitor` (a pure washer would be `Washer-Monitor`) - a
token with the wrong scope answers appliance listing fine but every
status request with 403 `insufficient_scope`.

1. **Developer account + app**: register free at
   <https://developer.home-connect.com/> (login with the Home Connect /
   SingleKey ID that also has the washer in the app), then "Register
   Application", flow type **OAuth Authorization Code Flow**, redirect
   URI e.g. `http://localhost:8080/` (nothing needs to listen there -
   you only copy the code from the address bar). You get client id and
   client secret.
2. **One-time consent**: open in a browser (one line):

   ```
   https://api.home-connect.com/security/oauth/authorize?response_type=code&client_id=<CLIENT_ID>&redirect_uri=http://localhost:8080/&scope=IdentifyAppliance%20WasherDryer-Monitor
   ```

   Log in, select the washer, confirm. The browser jumps to
   `http://localhost:8080/?code=<CODE>` (an error page is fine - the
   code is in the URL). The code is single-use and short-lived.
3. **Exchange the code for tokens** (immediately, the code burns fast):

   ```bash
   curl -X POST https://api.home-connect.com/security/oauth/token \
     -d grant_type=authorization_code \
     -d client_id=<CLIENT_ID> \
     -d client_secret=<CLIENT_SECRET> \
     -d redirect_uri=http://localhost:8080/ \
     -d code=<CODE>
   ```

   The JSON response contains the `refresh_token`.
   An `invalid_grant` error means: stale/used code or a redirect URI that
   is not byte-identical in app, authorize URL and curl - get a fresh
   code and exchange it right away.
4. **Env**: `HOMECONNECT_CLIENT_ID`, `HOMECONNECT_CLIENT_SECRET`,
   `HOMECONNECT_REFRESH_TOKEN` (from the exchange) and
   `HOMECONNECT_HAID` (the appliance id, e.g.
   `SIEMENS-WD14U512-XXXXXXXXXXXXXXXX` - visible in the Home Connect
   app under device details). The module refreshes the access token
   itself (daily); the refresh token stays valid as long as it is used
   at least every 60 days, which daily washing fulfills by itself.

The washer reports `connected: false` while it is off - the module then
shows "Waschmaschine • offline" and leaves the hud rotation (ADR-0006).




## Programs

The host spawns exactly one display program at a time. Since the Step 4
consolidation (issue #10) that program is the single **display child**
([display](../display)), which hosts all content as modules. The frontend
route picks the module; switching modules means the host respawns the child
with another `--module=<name>` argument.

### [display](../display) — the one display child

Modules and their frontend routes:
- `hud` — rotation of everything: BVG, Fluidd, calendar, soccer bl1/bl2,
  per-kid lesson plans, weather in the header
- `hudschool` — lesson plans for the kids; the data lives in
  `display/data/lesson-plans.json` (edit + push + re-switch, no rebuild).
  The rotation also hosts the weekly chores screen and one animated gif
  slot (`pixelgifs`) per pass.
- `soccer` — per league (bl1, then bl2) three pages (issue #78): the
  current matchday (5 s), the table (8 s; all 18 teams on one
  page in two columns of 9, 4x6 font: rank in its zone color - green
  Champions League / promotion, orange relegation playoff, red
  relegation - short name, goal difference, points) and the top 9
  scorers (5 s, shared ranks for equal goals). The favorite team
  (`SOCCER_FAVORITE_TEAM`, default `Hertha`, matched as part of the
  team name; empty switches it off) is drawn in white: its match, its
  table row and its scorers. OpenLigaDB's scorer list has no club, so
  the club comes from the season's match data (hourly, ~400 KB).
  Livescore (issue #102, ADR-0014): the matchday polls every minute
  while a match runs (else every 10 min, at the latest at the next
  kickoff); OpenLigaDB lags live, so ESPN's public scoreboard (no key)
  lays score, state and match clock over every running match. Live rows
  are green, a fresh goal red for 2 min, a kickoff time („Sa 15:30")
  gray. The status footer source `team` shows the favorite's match:
  „St. Pauli 0:1 Hertha 37'", „TOR! …" for 2 min after a goal,
  „Endstand: …" for 30 min after. The
  single pages are routes of their own for custom HUDs
  (`soccer-bl1`/`soccer-bl2` = the live matchday of one league (#102),
  `soccer-table-bl1`, `soccer-scorers-bl2`, ...); the `hud` rotation
  keeps the matchday only.
- `bvg` — public transport departures (needs `BVG_STATIONS`)
- `fluidd` — Snapmaker U1 print status via Moonraker (needs `FLUIDD_URL`;
  optional `MOONRAKER_API_KEY`)
- `webcam` — the printer's built-in camera live, full panel (issue #64).
  The printer serves no stream, only a JPEG the camera rewrites every
  ~3 s while its monitor runs: the module polls it, crops it to fill
  192x128 and wakes the camera (`camera.start_monitor` over the
  Moonraker websocket) on every route entry and, with a 60 s
  cooldown, whenever the picture is stale. A frame older than 30 s
  shows „Kamera aus". The snapshot URL comes from Moonraker's webcam
  list (`FLUIDD_URL`); `WEBCAM_URL` overrides it. Never in a rotation.
- `unifi` — network overview of the UniFi OS console (issue #29):
  „Netzwerk OK" with the client count vs. alarm when a subsystem is
  not ok (WAN down first of all); always in the `hud` rotation, plus an
  always-on line as a status footer source. Needs `UNIFI_HOST` +
  `UNIFI_API_KEY` (API key from the Network application settings);
  the threat count stays away until IPS events are readable, the
  detail dashboard is issue #65.
- `unifidetail` — the network dashboard (issue #65), laid out like
  the status page: centered title, one 5x8 line per subsystem with the
  key in house blue and the value in its state color (WAN latency
  and public IP, the ISP name for the Internet line, WLAN/LAN/VPN
  client counts, "ok", or "Störung, N offline" naming dropped
  devices), plus the live down/up traffic and the last speedtest's
  down/up rates - shown only with real values, no fake zeros.
  Deliberately not in the `hud` rotation and not in the status footer;
  same env as `unifi`.
- `newsticker` — RSS headlines as a scrolling ticker (always registered;
  defaults to the tagesschau feed, override with `NEWS_RSS_URL`)
- `tasks` — family tasks: the weekly chores split screen (Mathilda left,
  Helena right, 2 required in white + 2 optional in green each) rotating
  with one todo page per person (open on top, done in gray). Data lives in
  `data/tasks.json` (deploy-excluded, seeded with the person roster on the
  Pi), edited via the web frontend and served through the `/api/tasks`
  REST endpoints. The chores screen also rides along in the `hudschool`
  rotation.
- `lava` / `campfire` — full-screen ambience (issue #68): a lava
  lamp (metaballs - the wax blobs merge and split over the dim lamp
  glass) or a campfire (the classic heat-buffer fire: wandering hot
  spots, turbulence and a black-red-orange-yellow palette). First
  modules with the `fullPanel` capability: no header,
  no footer strip, the full 192x128 at a 100 ms frame rate. Never in
  a rotation - deliberate mood light, started per tile or
  `START_SERVICE`.
- footer ticker — a 10 px news strip below the module content, enabled per
  module with `NEWS_FOOTER_<MODULE>=<feed-url>` (module names: hud, school,
  soccer, bvg, fluidd, ...; never during `draw` and `newsticker`); the top 3
  headlines scroll as an endless band, the ticker lifts the module's frame
  rate to 100 ms for smooth scrolling
- `imageslider` — images from `IMAGE_FOLDER`, each fading in from black;
  the current high-contrast set lives in `display/data/images/` (local-only,
  shipped by rsync)
- `pixelgifs` — animated GIFs from `PIXEL_GIF_FOLDER` (default
  `display/data/pixelgifs/`, deploy-excluded: the module creates and owns
  it on the Pi), 10 s per gif, the animation looping at the frame rate the
  gif itself declares. With `GIPHY_API_KEY` the module fills the folder on
  start: one search for `GIPHY_QUERY` (default `pixel art`, rating g, ~12
  hits), downloads as `giphy-<query>-<id>.gif`, dedupe per gif id; a query
  change removes the old query's downloads, hand-picked GIFs stay. The
  frontend search field persists its query to `data/pixelgifs-query.json`
  and starts the module. See ADR-0003 for the download-to-cache decision.
- `jokeoftheday` — one joke per day (issue #25), always registered. The
  pool comes from `JOKE_URL` (default: the free witzapi.de API) with
  `display/data/jokes.json` (array of strings, edit + re-switch, no
  rebuild) as the fallback; the joke is picked deterministically per date
  and stays stable for the whole day. Short jokes sit as a static
  centered block, long ones scroll horizontally.
- `screensaver` — drifting bubbles; the one module with a fast (20 ms) frame
  loop, like the original standalone ScreenSaver
- `schimpfolino` — the swear generator; dictionary in
  `display/data/dictionary/`
- `draw` — interactive drawing via websocket (socket.io) or API; the host
  spawns this module with an IPC channel and forwards the frontend messages

### [Video](../Video)
- standalone C++ application (`video-viewer`); the host passes a path to a
  file. The only display program that is not a module, by design.
- The video should be prepared (scaled to LED screen size) in order to reduce flickering through heavy computing. See https://github.com/hzeller/rpi-rgb-led-matrix for further information.
- The viewer drops root after the hardware init (no `--led-no-drop-privs`)
  and runs as `daemon`: `Video/` and `VIDEO_FILE` must be world-readable.
- **Video links (#75):** `POST /api/video` with `{ "url": "https://…" }` plays
  a video from the web once: MP4/MOV (H.264), WebM, HLS (`.m3u8`), GIF. Only
  http(s) links; the webserver checks the link first (HEAD, ranged-GET
  fallback) and rejects webpages such as YouTube with "Das ist kein
  Video-Link" while the old module keeps running. At the end of the video,
  or on `POST /api/video/stop`, Uschi returns to the module that ran before.
  `GET /api/video` lists the last 5 links (`data/video-links.json`, never
  synced). Nextcloud share links work with `/download` appended. Nothing
  extra to install: the video-viewer's FFmpeg opens https itself. Tested on
  klaus (Pi 4, 2 free cores): up to 1080p at 30 fps plays in real time
  (360p ~12 %, 720p ~25 %, 1080p ~64 % per core); 1080p at 60 fps is too
  much and plays at roughly half speed.

- **Nextcloud videos (#75):** set `NEXTCLOUD_URL`, `NEXTCLOUD_USER`,
  `NEXTCLOUD_APP_PASSWORD`, `NEXTCLOUD_VIDEO_FOLDER` in `.env` (dedicated user
  with a read-only share of one folder, no subfolders). The webserver lists
  the folder (`GET /api/nextcloud/videos`), proxies previews
  (`/api/nextcloud/preview/<fileId>`) and streams with Range support
  (`/api/nextcloud/stream/<name>`); `POST /api/nextcloud/play { name }`
  plays through that local proxy, so the app password never reaches a
  client or the video-viewer. If the cloud's public name resolves outside
  the LAN, map it to the local IP in klaus' `/etc/hosts`.
- **Prepared copies:** full-size 1080p/60 fps videos stutter on the Pi. Run
  [deploy/nextcloud/uschi-transcode.sh](../deploy/nextcloud/uschi-transcode.sh)
  next to Nextcloud: it writes 192x128 / 30 fps copies into the folder's
  `uschi` subfolder, and `POST /api/nextcloud/play` uses the copy whenever
  one exists (the response says `prepared: true`). Simpler, as on klaus:
  point `NEXTCLOUD_VIDEO_FOLDER` at the `uschi` subfolder itself (e.g.
  `Public/uschi`), then the apps list only the prepared copies.

### Building blocks
- [packages/renderer](../packages/renderer) — the Renderer abstraction every
  module draws against, plus the frame clock (RealClock/MemoryRenderer)
- [packages/shared](../packages/shared) — the single matrix config, fonts,
  weather icons, text helpers and the image loader used by all modules


## Uschi as service on Raspberry Pi

The unit file lives in the repo: [deploy/uschi2026.service](../deploy/uschi2026.service).
It runs as a non-root user (the node binary carries `setcap cap_sys_nice=eip`
so the matrix timing works without root) with WorkingDirectory `/opt/uschi2026/Uschi`.

```bash
sudo install -m 644 deploy/uschi2026.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now uschi2026
```

- status: `sudo systemctl status uschi2026`
- logs: `journalctl -u uschi2026 -f`

## Working with uschi
I create some aliases in my .zshrc (or .alias)

```bash
alias uschi_stop="sudo systemctl stop uschi2026"
alias uschi_start="sudo systemctl start uschi2026"
alias uschi_log="journalctl -u uschi2026 -f"
alias uschi_push="./deploy/push.sh"
```

