# Uschi

Uschi is a Raspberry Pi powered personal helper: a LED matrix display system that shows information modules and is controlled via a web frontend.

## Language

**Uschi**:
The whole system: the Raspberry Pi, the LED matrix, and the software driving it.
_Avoid_: the project, the display (that is only the hardware)

**Core**:
The backend part of Uschi that hosts the web interface and decides which **Module** is displayed.
_Avoid_: GUI, hud, server, CLI (names of old code locations)

**Module**:
A display feature of Uschi that renders one kind of content (e.g. School, Soccer, ImageSlider, Schimpfolino) into the content area of the matrix. Only one Module is active at a time; the Core switches between them.
_Avoid_: Application, Service, screen, widget

**Display**:
The single child process the Core spawns to drive the matrix. It hosts all
Modules and switches between them in-process (ADR-0008); the video-viewer
binary is its one external exception. Replaces the era of one process per
program.
_Avoid_: GUI, hud, display app, renderer (that is the drawing abstraction)

**Renderer**:
The component that turns drawing commands into lit LEDs on the matrix. The same drawing commands can target the real hardware or a test fake.
_Avoid_: matrix (that is the hardware), canvas, display

**Flicker**:
Visible instability of the LED matrix image, caused by the matrix refresh being interrupted or delayed. The primary rendering quality criterion: a change that is functionally correct can still be rejected because the panel flickers.
_Avoid_: glitch, tearing, jank

**Frontend**:
The web GUI humans use to control Uschi: switching Modules and sending messages or draw input to the Core.
_Avoid_: GUI, web interface, web app

**Rotation**:
The automatic sequence that shows one Module after another in the content area, each for a fixed number of seconds. A Module can decline its slot when it has nothing to show; the Rotation only visits the willing ones. The hud route is a Rotation over all available modules.
_Avoid_: slideshow, carousel, loop

**Footer**:
The strip at the bottom edge of the matrix, below every Module's content area. It scrolls the configured news feed (`NEWS_FOOTER_<MODULE>`); when no feed is configured, a Module that owns the strip may fill it with static content instead (the status Module's credits).
_Avoid_: ticker (that is the scrolling movement), status bar

**Livescore**:
The running score of a soccer match while it is played, refreshed every minute inside its Match window - on the soccer matchday pages and as the `team` line of the status Footer („St. Pauli 0:1 Hertha 37'"). OpenLigaDB gives the matchday, ESPN the live score and match clock on top (ADR-0014).
_Avoid_: live ticker, live result

**Match window**:
The time a match counts as running: from kickoff until the source flags it finished (ESPN's state when available), at most 2.5 hours. Inside it the Livescore polls every minute, outside every 10 minutes.
_Avoid_: match time, game window
