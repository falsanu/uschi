# Rotation modules are optional: active() gates the rotation slot

A Module can decide at runtime that it has nothing to show: the optional
`active()` method on the `Module` interface (renderer package) defaults to
active, and the RotationModule cycles only over children that return
`true`. The first consumer is the Spotify module (#30): it joins the hud
rotation only while a track is playing (a paused track counts as active),
so no five-second "nothing is playing" window wastes a rotation slot.
When no child is active, the rotation falls back to the first child so
the panel always shows something.

## Considered options

- Special-casing Spotify inside the RotationModule: rejected — every
  future conditional module (presence, calendar with no events today)
  would have to touch the rotation code again; the condition belongs to
  the module that knows it.
- A child drawing blank/its own idle line while in the rotation:
  rejected — the hud slot would burn five seconds on content nobody
  asked to see; the module's idle line stays reserved for its own route.
- Respawn/rebuild of the rotation when a child's state changes:
  rejected — a display child is only respawned by the Core on route
  switches (ADR-0001); runtime state must be handled inside the running
  process.
