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
Modules and rotates them; the video-viewer binary is its one external
exception. Replaces the era of one process per program.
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
