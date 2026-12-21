# Uschi

Uschi is a Raspberry Pi powered personal helper. You talk it does.

![Uschi on Desk](doc/images/IMG_9515.jpg?raw=true)

Big shout out to:

**[Henner Zeller](https://github.com/hzeller)**  
for creating this awesome piece of software:  
https://github.com/hzeller/rpi-rgb-led-matrix

**[Alex Eden](https://github.com/alexeden)**  
for creating these awesome nodejs/typescript bindings:  
https://github.com/alexeden/rpi-led-matrix

## Features

Every display feature is one module of the display child, started via its
frontend route (or `START_SERVICE`, see [Setup](doc/setup.md)):

| Feature | Route | Config |
|---|---|---|
| Weather (current temp + icon, header widget) | everywhere | – |
| Weather week: 7-day forecast as one compact frame | `weatherweek` | optional `WEATHER_LAT`, `WEATHER_LON` (defaults to Berlin) |
| School: kids' lesson plans | `hudschool` | – |
| Calendar | in `hud` / `hudschool` rotation | `CALENDAR_URL` |
| BVG transit departures | `bvg`, in `hud` | `BVG_STATIONS` |
| Commute (#110): the ride from home to a destination - „Los in X min" (from the door, walk included, minus a buffer; green/yellow/red by urgency), top right whose ride (person or place) and the arrival, the best journey as a timeline (one bar per ride in its BVG line color with the line name, walks grey dotted, departure + boarding stop under each ride), two alternatives below; real-time times, delays yellow „+N", cancelled journeys red, struck through and sorted last; polled every minute. One view per family member (tasks roster) with their own destination, plus the free view for a destination chosen on demand (search stops, addresses and places on the web page `/weg`, in the iOS app „Weg" or the menu bar; shown at once, stays until something else is chosen, last 5 kept). Destinations in `data/commute.json` on the Pi (deploy-excluded); voice: „Arbeitsweg", „Weg von Helena", „Helenas Weg" | `commute` (on-demand destination, U Spittelmarkt until one is chosen), `commute/<person>` (e.g. `commute/helena`, also in custom HUDs); persons marked „im School-HUD" ride along in `hudschool`; `GET /api/commute`, `GET /api/commute/search?q=`, `POST /api/commute/go {target}`, `PUT /api/commute/people/<name> {target, school}` | `COMMUTE_FROM` (home as `lat,lon`), optional `COMMUTE_TO` (default U Spittelmarkt), `COMMUTE_BUFFER_MIN` (default 2, one for all) |
| 3D print status (Snapmaker U1 via Fluidd/Moonraker) | `fluidd`, in `hud` | `FLUIDD_URL`, optional `MOONRAKER_API_KEY` |
| 3D printer camera live (snapshot every ~3 s, crop-to-fill, full panel; wakes the camera, „Kamera aus" when stale) | `webcam` | `FLUIDD_URL` (URL discovered via Moonraker), optional `WEBCAM_URL` override |
| UniFi network status („Netzwerk OK" + clients vs. alarm; always-on footer line) | `unifi`, in `hud` | `UNIFI_HOST`, `UNIFI_API_KEY` |
| UniFi network dashboard (status-page layout: WAN latency + public IP, ISP, clients, live traffic, speedtest) | `unifidetail` | `UNIFI_HOST`, `UNIFI_API_KEY` |
| Spotify now playing (artist, title, cover pixel art, progress bar; idle line when nothing plays) | `spotify`, in `hud` only while a track exists (ADR-0006) | `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `SPOTIFY_REFRESH_TOKEN` |
| Washing machine (Siemens/Home Connect: program, options like temperature/spin speed, wash phase, remaining time, progress bar, pixel icon) | `washing`, in `hud` only while a program runs or just finished (ADR-0006) | `HOMECONNECT_CLIENT_ID`, `HOMECONNECT_CLIENT_SECRET`, `HOMECONNECT_REFRESH_TOKEN`, `HOMECONNECT_HAID` |
| News headlines (RSS, centered flow text with crossfade) | `newsticker` | optional `NEWS_RSS_URL` (defaults to tagesschau) |
| News footer ticker (top 3 headlines, scrolling strip below the module) | per module, e.g. `hud`, `school`, `soccer` | optional `NEWS_FOOTER_<MODULE>` per module |
| Status footer (live fluidd + washing one-liners like „Waschen: Baumwolle Rest 42 min", the favorite team's livescore like „St. Pauli 0:1 Hertha 37'" / „TOR! …" / „Endstand: …" (#102, live via ESPN overlay, ADR-0014), scrolling strip; falls through to the news feed when nothing is active) | per module (module name, e.g. `school` for the `hudschool` route) | `STATUS_FOOTER_<MODULE>=fluidd,washing,unifi,team` (`team` = `SOCCER_FAVORITE_TEAM`), optional `NEWS_FOOTER_<MODULE>` as idle fallthrough |
| Tasks: weekly chores per kid (split screen) + personal todo lists (fed via the web UI) | `tasks`, chores also in `hudschool` | – |
| Soccer bl1/bl2 (openligaDB): per league matchday (5 s) → table (8 s, all 18 in two columns, zones colored) → top 9 scorers (5 s); the favorite team's match, table row and scorers in white; livescore (#102): polled every minute while a match runs, live scores from ESPN over the OpenLigaDB matchday (ADR-0014), live rows green, a fresh goal red for 2 min, kickoff time („Sa 15:30") before the match | `soccer` (all six pages), matchday also in `hud`; single pages `soccer-bl1/bl2` (live matchday of one league, #102), `soccer-table-bl1/bl2`, `soccer-scorers-bl1/bl2` for custom HUDs | optional `SOCCER_FAVORITE_TEAM` (default `Hertha`, empty = off) |
| Image slideshow | `imageslider` | `IMAGE_FOLDER` |
| Animated pixel-art GIFs (local folder, optionally filled from Giphy) | `pixelgifs`, one gif slot in the `hudschool` rotation | `PIXEL_GIF_FOLDER`, optional `GIPHY_API_KEY`, `GIPHY_QUERY` |
| Word of the day (DWDS „Artikel des Tages") | `wordoftheday` | optional `WORD_OF_THE_DAY_URL` (defaults to DWDS) |
| Untis: the kids' school week live from WebUntis - week grid with start times (like School; running lesson yellow, substitutions orange, cancellations red and struck through, exams purple), then the open homework two per page, always with the full text, then the announced exams (Klassenarbeiten, LEKs) | `untis` (all three), `untis-plan`, `untis-homework`, `untis-exams` (single pages for custom HUDs) | `UNTIS_KIDS`, `UNTIS_SERVER`, `UNTIS_SCHOOL`, per kid `UNTIS_<KID>_USER` + `_PASSWORD` or `_SECRET` (see `.env.sample`) |
| Watch faces: pixel clocks (digital, analog, binary) in the full content area | `watchfaces` | optional `WATCHFACE`, or the face picker in the web UI |
| Video (prepared file, looped) | `video` | `VIDEO_FILE` |
| Video link (http(s) MP4/WebM/HLS/GIF, once, then back; `POST /api/video`, `POST /api/video/stop`, last 5 in `data/video-links.json`) | – | – |
| Screensaver | `screensaver` | – |
| Ambience: lava lamp (morphing red-orange wax, full panel) | `lava` | – |
| Ambience: campfire (flickering flames + sparks, full panel) | `campfire` | – |
| Schimpfolino insults | `schimpfolino` | – |
| Joke of the day (witzapi.de, local fallback `display/data/jokes.json`) | `jokeoftheday` | optional `JOKE_URL` |
| Status: Uschi version + system state (hostname, IP, OS, CPU temp, RAM, uptime, keys in the house blue; the node version only via `GET /api/status`) and Mistral token consumption („Tokens: heute / total", only with `MISTRAL_API_KEY`), credits in the footer strip | `status`, also `GET /api/status` for frontends (there: `mistralTokensToday` / `mistralTokensTotal`, counted at the MistralClient seam into `data/mistral-tokens.json`) | `MISTRAL_API_KEY` only for the Tokens line (a `NEWS_FOOTER_STATUS` ticker displaces the credits) |
| Custom HUDs (#58): own rotations defined in the web UI (`/huds`) - which modules, per-module seconds, footer (news/kids/status), startable from web, iOS and macOS; the startup display is configurable there too and wins over `START_SERVICE` | `hud/<id>`; built-in `hud` stays as fallback | none (persisted in `data/huds.json` on the Pi) |
| Drawing & text via web interface | `draw` | – |
| Voice (#2): Uschi speaks (Mistral TTS, cheerful voice „Marie" (excited, speaks German), FIFO queue, `aplay` on the USB sound card) and listens - typed command, browser push-to-talk / audio upload, or the Pi's USB mic (push-to-talk via the web UI, optionally the local openWakeWord wake word „Hey Uschi", self-trained: [guide](docs/wakeword-training.md)). Speech goes through Mistral STT; „starte <Anzeige>" or just its name („Druckstatus") runs locally (works offline; the spoken names and descriptions of all modules are in `Uschi/src/voice/modules.ts`), everything else via Mistral tool calling (add/list/complete todos, start a display, status, message). Transcript and answer appear as a banner over every module. While she records (after „Hey Uschi" or push-to-talk) the banner shows „Ich höre zu …" with a live level bar - green below the speech threshold (grey tick), yellow above - and disappears the moment the recording ends. The „Nicht zuhören" button closes the Pi's mic; after every start it is off until someone switches it on; a dot left of „Uschi" in the panel and web header is green while the wake word is active, red otherwise. A slider sets how loud „Hey Uschi" must be (1 only loud calls - 10 also quiet ones, default 7), effective at once. The iOS and macOS apps have hold-to-talk with their own microphone, the dot, the switch and the slider; hold-to-talk in the browser needs https (#104). An optional `data/chime.wav` on the Pi plays when Uschi heard „Hey Uschi". Conversation: after an answer heard through the Pi's mic Uschi listens about 6 s more without the wake word (banner „Noch was?", the chime), so a follow-up or a reply to her question needs no „Hey Uschi"; silence, „Danke", „Tschüss" or „Stopp" ends it. She remembers the last 8 questions and answers for 2 minutes (shared by the Pi's mic, the web UI and the apps). Audio only over USB - the onboard audio stays off (ADR-0011) | web UI `/sprechen`; `POST /api/say {text}`, `POST /api/voice` (raw audio body), `POST /api/voice/text {text}`, `POST /api/listen`, `POST /api/voice/mute {muted}`, `POST /api/voice/sensitivity {sensitivity}`, `GET /api/voice` | `MISTRAL_API_KEY`; optional `MISTRAL_TTS_VOICE`, `MISTRAL_TTS_MODEL`, `MISTRAL_TTS_EMOTION` (optional emotion tag), `MISTRAL_STT_MODEL`, `USCHI_CHATTY`, `USCHI_AUDIO_DEVICE`, `USCHI_MIC_DEVICE`, `USCHI_VOICE=off`, `USCHI_VAD_THRESHOLD`, `USCHI_FOLLOWUP_MS` (0 = no follow-up), `USCHI_WAKEWORD_MIN_LEVEL`, `USCHI_WAKEWORD_MODEL` + `USCHI_WAKEWORD_PYTHON` (see `.env.sample`) |

## Planned Features

Most ideas are specced in the [open issues](https://github.com/falsanu/uschi/issues):
[Snake](https://github.com/falsanu/uschi/issues/23),
[Spotify now playing](https://github.com/falsanu/uschi/issues/30),
[Footer news ticker](https://github.com/falsanu/uschi/issues/32),
and the [migration map](https://github.com/falsanu/uschi/issues/5).

## Installation

see [Setup](doc/setup.md)

## iOS App

The native app under `ios/UschiApp` (SwiftUI, universal iPhone + iPad, min
iOS 18) mirrors the web frontend: module switching, styled text with the
500 ms debounce, live drawing over Socket.IO (192x128), the tasks panel
(weekly chores + monthly specials), personal todos and a settings screen
with connection test and version display (`GET /api/status`). The Xcode
project is generated headless via
[XcodeGen](https://github.com/yonaskolb/XcodeGen) - `ios/project.yml` is
the source of truth, the generated `.xcodeproj` is gitignored.

**Power on via Apple Home (#48).** The Pi hangs on a smart plug named
**„Uschi“** in Apple Home. The start page checks on open, pull-to-refresh,
return from the background and after a failed module tap whether the
webserver answers (6 s request timeout). Only when it does not, the app
reads the plug over HomeKit - so the HomeKit permission prompt never
appears while the Pi runs - and shows a card above the modules:

| Plug | Card |
| --- | --- |
| off | „Uschi ist aus“ with **Ein** |
| on | „Uschi antwortet nicht“ with **Erneut prüfen** (Ein would change nothing) |
| unreadable (no access, no home, no device „Uschi“) | „Uschi nicht erreichbar“ with **Ein** |

**Ein** switches the plug on, then polls the webserver every 2 s for up
to 90 s (wall time) while the card shows the boot progress; it
disappears once Uschi answers. Errors (no access, device not found, no
power control) appear in red under the button. The settings screen
offers the same button after a failed connection test; Tasks and Todos
only point to the start page. HomeKit needs the
`com.apple.developer.homekit` entitlement
(`ios/UschiApp/Resources/UschiApp.entitlements`) and
`NSHomeKitUsageDescription`; both work with the free personal team. The
plug name is the constant `PowerOnModel.deviceName`. Native macOS has no
HomeKit, so the menu bar app has no Ein button. Before switching the
plug off, shut the Pi down cleanly (`sudo shutdown -h now`) to protect
the SD card.

**Voice (#2).** "Halten zum Sprechen" sits at the
bottom of the Module screen and on the "Sprechen" screen. While the button is held the app records
16 kHz mono WAV (at most 30 s) and sends it to `POST /api/voice` on
release; Uschi answers aloud on the Pi, the app shows what she heard and
said. The "Sprechen" screen also has the switch for the Pi's microphone
and the "Hey Uschi" sensitivity; the dot next to the wordmark shows
whether the wake word is active. The first use asks for the microphone
(`NSMicrophoneUsageDescription`).

The interface follows the checked-in specification
[`docs/Uschi-Design/USCHI_IOS_DESIGN.md`](docs/Uschi-Design/USCHI_IOS_DESIGN.md)
(dark-only, native controls, lime AccentColor asset; reference captures
under `docs/Uschi-Design/references/`, decision recorded in
[ADR-0005](docs/adr/0005-ios-design-spec.md)). AGENTS.md links the spec
for anyone working on the app.

```bash
# generate the project once (or after adding files)
brew install xcodegen
cd ios && xcodegen --spec project.yml

# build and run all tests (unit + UI) from the command line
xcodebuild -project ios/UschiApp.xcodeproj -scheme UschiApp \
  -destination 'platform=iOS Simulator,name=iPad Pro 11-inch (M5)' test

# run it in the simulator (open a specific screen: --screen=<name>)
xcrun simctl boot "iPad Pro 11-inch (M5)"
xcrun simctl install booted <path-to-DerivedData>/Debug-iphonesimulator/UschiApp.app
xcrun simctl launch booted de.falsanu.uschi --screen=draw
```

Headless smoke test against the Pi (starts the draw module, posts a
message, sends 20 draw points over the socket; delivery is verified in
the Pi's journalctl):

```bash
xcrun simctl launch --console-pty booted de.falsanu.uschi \
  --smoke --smoke-base-url=http://klaus.local:3000
```

To install on a real device: open the generated project in Xcode once,
select your personal team under Signing & Capabilities (free
provisioning, Bundle-ID `de.falsanu.uschi`) and press Run. If a fresh
install does not start from the home screen, trust the developer
profile and restart the device once - afterwards the app runs on its
own; device and Pi only need to share the WLAN (free profiles expire
after 7 days, a fresh Xcode run renews them). Plain `http://` to the
Pi is allowed via the ATS exception in `Info.plist`
(`NSAllowsLocalNetworking` + exception domain `klaus.local`). `ios/`
is excluded from the deploy rsync (see `deploy/config.sh`).

## macOS-Menüleiste

The native menu bar app under `ios/UschiMenuBar` (SwiftUI, macOS 27,
Bundle-ID `de.falsanu.uschi.menubar`, `LSUIElement` - no Dock icon)
puts the everyday control of the matrix at the top right of the Mac:
the catalog modules (HUD, School, … incl. the status module from #44)
plus "Aus" as menu entries - each with the SF Symbol of
the iOS app's module tiles; a native menu shows checkmark and image in
one slot, so the active entry carries the checkmark instead of its
icon - plus the base URL (shared UserDefaults logic, default
`http://klaus.local:3000`), "Beim Anmelden starten" via `SMAppService`
and the "Uschi v…" line from `GET /api/status`. The checkmark is
tracked locally - the webserver has no endpoint for the running
service - so at launch no entry is checked until the first switch
from this Mac. Text, drawing and tasks are later phases (issue #49).
It compiles the platform-neutral sources of the iOS app; the same
`ios/project.yml` is the source of truth.

```bash
# generate the project once (or after adding files)
brew install xcodegen
cd ios && xcodegen --spec project.yml

# build + test headless (shared logic tests run for macOS too)
xcodebuild -project ios/UschiApp.xcodeproj -scheme UschiMenuBar \
  -destination 'platform=macOS' -derivedDataPath ios/build test

# start it: the Uschi icon (the favicon swirl as template image)
# appears in the menu bar
open ios/build/Build/Products/Debug/UschiMenuBar.app
```

**Voice (#2).** "Halten zum Sprechen" sits at the
top of the window, the ear next to it switches the Pi's microphone. While the button is held the app records
16 kHz mono WAV (at most 30 s) and sends it to `POST /api/voice` on
release; Uschi answers aloud on the Pi, the app shows what she heard and
said. The "Hey Uschi" sensitivity is in the settings (gear), the dot
next to the wordmark shows whether the wake word is active. The first use asks for the microphone
(`NSMicrophoneUsageDescription`).

"Beim Anmelden starten" registers the app via `SMAppService.mainApp`
(System Settings > General > Login Items). Headless smoke test
against the Pi (version from `GET /api/status`, module switch via
REST, one text message; delivery is verified in the Pi's journalctl):

```bash
ios/build/Build/Products/Debug/UschiMenuBar.app/Contents/MacOS/UschiMenuBar \
  --smoke --smoke-base-url=http://klaus.local:3000
```

## Shopping List
(no affiliate links)
### Raspberry
Raspberry Pi 5 
[Reichelt](https://www.reichelt.de/raspberry-pi-5-b-4x-2-4-ghz-8-gb-ram-wlan-bt-rasp-pi-5-b-8gb-p359846.html?&trstct=vrt_pdn&nbc=1)  
Power Supply
[Reichelt](https://www.reichelt.de/raspberry-pi-netzteil-5-1-v-5-0-a-usb-type-c-eu-schwarz-rpi-ps-27w-bk-eu-p360111.html?&nbc=1&trstct=lsbght_sldr::359846)  
Cooling
[Reichelt](https://www.reichelt.de/raspberry-pi-luefter-fuer-raspberry-pi-5-rasp-active-cool-p360116.html?&nbc=1&trstct=lsbght_sldr::359846)  
SD-Card (any size > 16GB will be ok)
[Reichelt](https://www.reichelt.de/microsdhx-speicherkarte-256gb-sdsqxcd256ggn6ma-p358292.html?&trstct=pol_1&nbc=1)

### LEDs

6x RGB-LED-Matrix-Panel, 2 mm, 64 x 64 Pixel
[RoboShop](https://eu.robotshop.com/de/products/rgb-vollfarb-led-matrix-panel-2-mm-abstand-64-x-64-pixel-einstellbare-helligkeit)


## LED Power Supply
- without fan 
- a lot of watts, as 24,576 LEDs need to be powered in the end

[Ebay](https://www.ebay.de/itm/310840219652)
Must still be configured according to the LET-panels

_Uschi Uses:_
Output voltage: 1: +5V,
Structure: LED power supply (IP67), power supply series: 
08: LPV-100 (100W series)

*Propably a 45W alternative is working too, but I haven't tested yet*
[Amazon](https://www.amazon.de/gp/product/B00MWQF08C/ref=ppx_yo_dt_b_search_asin_title?ie=UTF8&psc=1)


### Raspberry Pi Hat
Joy-IT Matrix-Controllerboard für RGB-LED-Matrix, inkl Lüfter
[ELV](https://de.elv.com/p/joy-it-matrix-controllerboard-fuer-rgb-led-matrix-inkl-luefter-P251185/?utm_source=google&utm_medium=cpc&utm_campaign=Gads_de)





# Contributing

Feel free to contribute, lets discuss what could be done better.



# Contribution

[Weather Icons](https://dribbble.com/shots/3247006-Daily-UI-Weather-card-icons  
)
[Socket.io](https://github.com/socketio/socket.io)  
[mantine.dev](https://mantine.dev)  
https://github.com/hzeller/rpi-rgb-led-matrix  
https://github.com/alexeden/rpi-led-matrix  
