# One display process at a time, isolated from the host process

> **Superseded by ADR-0008** (issue #54): the child still owns the matrix
> alone and never shares a process with the webserver, but module
> switches now happen in-process in that one child instead of by
> respawn. The flicker findings and the manual gate obligation below
> carry over unchanged.

The LED matrix flickers when the drawing process shares a process with other work
(such as the webserver). The empirically stable setup — chosen in the original
architecture and kept through the 2026 modernization — is a host process
(`uschi-cli webserver`) that spawns exactly one display child process at a time
and signals it (SIGHUP) on switch.

## Considered options

- One process for everything (webserver + display): rejected — the panel
  visibly flickered.
- One process per module with in-process switching: deferred until after the
  2026 migration; would need to prove flicker-freeness first.

## Constraints and unknowns

The exact mechanism was never identified; the fix is empirical, not proven
theory. Two observations to keep in mind before changing anything:

- The known-good configuration ran on a 32-bit Raspberry Pi OS (armv7l) on a
  Raspberry Pi 3 Model B+.
- **Update 2026-11-29: first light on 64-bit passed the human flicker gate.**
  klaus (Raspberry Pi 4 Model B, 64-bit Debian 12, Node 26, the node binary
  granted `cap_sys_nice` via setcap) ran hud, hudschool, schimpfolino,
  screensaver, draw and off for at least one minute each — stable, no flicker
  (human verdict). Caveat: a single panel was attached; the full rig
  (chain 3, parallel 2) must be re-checked the same way once connected.
- **Update 2026-11-29 (later that day): Gate C passed — the consolidated display child holds.**
  After the Step 4 consolidation (#10), the full route pass (hud, hudschool,
  imageslider, screensaver, schimpfolino, draw, video, off) passed at the
  panel. Notably the screensaver ran its 20 ms frame loop inside the display
  child without flicker — the afterSync pattern tolerates different frame
  delays, so per-module frame rates are safe within this architecture.
  video remains a standalone child (out of scope for #10).
- Flicker cannot be detected by automated tests. Any change to process model,
  refresh loop, or platform requires a manual visual check on the real panel;
  a change that passes correctness checks can still be rejected because it
  flickers.
