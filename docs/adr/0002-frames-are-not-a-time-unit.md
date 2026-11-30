# Frames are a rendering unit, not a time unit

Module logic must derive its timing from the wall clock (`Date.now()`),
never from counting draw calls. The frame rate is a per-module rendering
property (`preferredFrameMs`, lifted further by widgets like the footer
ticker), so "the Nth draw" has no fixed duration: when the footer ticker
lifts a 1 Hz module to 100 ms, every draw-count timer runs 10x fast - the
hud rotation once switched modules sub-second (fixed in 70c0f47).
Animations (fades, screensaver) are the exception: they define their own
fast frame rate and count frames on purpose.

## Considered options

- Keep modules at 1 Hz and slow the footer to one pixel per second:
  rejected - an unreadable ticker, the whole point of the footer was
  smooth scrolling.
- Per-module sub-clocks inside the display child: rejected - one frame
  loop drives the matrix (see ADR-0001); different rates mean one shared
  clock whose rate is the minimum across everything drawing.

## Consequences

- Tests control module timing with `vi.useFakeTimers({ toFake: ["Date"] })`
  and `vi.setSystemTime`.
- New modules must not use draw counters for anything a human perceives
  as a duration. Draw counters are only allowed inside an animation that
  also owns its frame rate via `preferredFrameMs`.
