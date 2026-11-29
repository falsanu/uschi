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

This repo is an npm workspace monorepo (see the root `package.json`); every
program is a workspace: `uschi-gui`, `uschi-hud`, `uschi-hudschool`,
`uschi-schimpfolino`, `uschi-draw`, `uschi-imageslider`, `uschi-screensaver`,
`uschi-cli` and `uschi-frontend`.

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
./deploy/push.sh uschi-hudschool  # sync, build just that workspace (no host restart)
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
- **Never commit or rsync the real .env** - it holds live secrets (OctoPrint
  key, published calendar URL). push.sh excludes it; push it deliberately
  with scp when the Pi needs it.

```bash
OCTO_API_KEY=YOUROCTOAPIKEY
OCTO_API_URL=http://IP-OF-OCTOPI/api
BVG_STATIONS="900140017 900141506"
IMAGE_FOLDER="/absolute/path/on/raspberry/with/trailing/slash/"
CALENDAR_URL=url_to_ical
VIDEO_FILE="/absolute/path/to/video.mp4"
# Optional:
# PORT=3000
# Display shown when the host starts; uses the frontend route names
# (hud, hudschool, soccer, bvg, imageslider, screensaver, schimpfolino,
# draw, video). Default: draw
# START_SERVICE=hudschool
```

To find corresponding BVG_Stations check: https://v6.bvg.transport.rest/getting-started.html



## Programs

These programms get spawned by the host, one at a time. They are workspaces;
`./deploy/push.sh` handles sync + build on the Pi. (GUI - `uschi-gui` - is the
consolidated display program with rotating content; it comes into play in
Step 4 of the migration, see the GitHub issues.)

### [Draw](../Draw)
- adds the possibility to draw on screen via websocket (socket.io) or API

### [HUD](../Hud) 
- shows calendar, public transport, weather, time, octoprint

### [HUDSchool](../HudSchool) 
- shows lesson plans for n kids

### [ImageSlider](../ImageSlider) 
- loads images from folder given by env variable in Uschis Management Software

### [Schimpfolino](../Schimpfolino) 
- throws bad words to you
  
### [ScreenSaver](../ScreenSaver) 
- An animation test based on my p5js sketch using `matrix.afterSync()`

### [Video](../Video)
- starts an C++ - Application and passes an path to a file
- The video should be prepared (scaled to LED screen size) in order to reduce flickering through heavy computing. See https://github.com/hzeller/rpi-rgb-led-matrix for further information.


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

