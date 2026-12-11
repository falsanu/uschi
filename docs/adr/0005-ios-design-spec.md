# iOS app follows the checked-in interface specification, not platform defaults

Issue #41 required the native app to follow Apple's Human Interface
Guidelines. With the app now the family's everyday tool, we replaced that
default styling with a binding, checked-in interface specification
(`docs/Uschi-Design/USCHI_IOS_DESIGN.md`, with original reference
captures): dark-only appearance, native controls and semantic colors,
one lime AccentColor asset (sRGB 0.827/0.988/0.012) reserved for the
primary action and active state. Every SwiftUI screen in `ios/UschiApp`
is built and reviewed against that spec; agents read it before touching
the app (see AGENTS.md).

## Considered options

- Platform-default HIG styling with system tint: rejected — the app is
  a control tool for a black LED matrix; the dark, accent-driven look
  gives the family's everyday tool its own identity (oriented on the
  Airframe Pro app).
- Custom theme layer with hand-built buttons and panels (the first
  restyle attempt): rejected — the spec explicitly prefers native
  controls, semantic backgrounds and grouped forms; custom chrome
  drifted from platform behavior.

## Amendment (2026-12-12): accent blue instead of lime

With the new app icon (#83) the AccentColor switched from lime to the
icon's blue, sRGB 0.212/0.663/0.910 (about `#36A9E8`, the display
header's `0x075078` brightened). The macOS menu bar app and the web
frontend use the same blue; everything else in this decision stands.
