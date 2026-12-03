# One display child, modules switch in-process (supersedes ADR-0001)

The display child stays exactly one process with its own native matrix
ownership - but it hosts every module at once, and a module switch is an
in-process handover instead of a kill+respawn. The host
(`uschi-cli webserver`) spawns the child once (always with an IPC
channel) and switches modules with `{type:"switch", module:"<name>"}`
over that channel; the dispatcher in `display/src` stops the outgoing
module and starts the incoming one.

This replaces ADR-0001's switching mechanism; ADR-0001's core finding -
display drawing must never share a process with the webserver - stays
untouched and is now part of this decision.

## Why (measured, grilling 2026-12-04, issue #54)

- A respawn switch measured ~2 s of dark panel: SIGTERM+wait, process
  spawn, native matrix init, font load, module start including its first
  data fetch.
- ADR-0001 itself had "one process per module with in-process switching"
  as a deferred option; the deferral condition (after the 2026
  migration) is met.
- The flicker was never caused by several modules in one display process;
  it was display work in the webserver process. RotationModule has done
  in-process module switching daily for years, flicker-free, human-gated.

## Decision

- One display child hosts all modules; switches are in-process
  (dispatcher: lazy instantiation, instance kept for the child's
  lifetime; `stop()` = pause - intervals off, no fetches, state kept;
  `start()` = resume from that state, so a switch back is instant).
- Everything the frame loop derives from the route is re-evaluated per
  active module on every frame: FRAME_MS, CONTENT_PADDING, the footer
  configuration and the footer services, and the IPC delivery (only the
  active interactive module receives frontend messages).
- The host stays supervisor: an unexpected child death (e.g. `kill -9`)
  respawns the child with the last module after a short delay; the
  initial `--module=` argument only matters for fresh spawns (boot,
  respawn, first start after `off`).
- `off` kills the display child exactly like before - truly dark, zero
  load; the next service start is the only spawn path besides the crash
  respawn.
- Video remains its own native child, unchanged.

## Crash nets

1. The frame loop wraps every frame in try/catch: a throwing `draw()`
   shows an error line instead of exiting the child.
2. Guard discipline stays mandatory (ADR-0001 / #17 principles).
3. The host respawn is the last net.

No runtime flag, no dual code paths; rollback is a redeploy of the
previous state.

## Measurement bar and flicker gate

- Software bar: a module switch takes < 200 ms (host switch log to the
  child's "running module" log), with no image dropout.
- The hard gate is human, as in ADR-0001: every route is switched live
  at the panel, each module watched for at least one minute, the eye
  decides. Merge only after a green gate. Automated tests cannot detect
  flicker; a change that passes every correctness check can still be
  rejected because it flickers.

## Consequences

- Module switches are latency-bound by IPC and `stop()`/`start()`, not by
  process spawn and matrix init.
- Every module with timers, intervals or subscriptions needs a complete
  `stop()` and an idempotent `start()` - the stop() audit is part of this
  decision and applies to future modules too.
- Background prefetch while paused is deliberately not in v1.
- ADR-0001 is superseded for the switching mechanism; its empirical
  flicker findings and the manual gate obligation carry over.
