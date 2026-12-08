# Event stream instead of polling for cloud APIs

The washer module (#56) is the first uschi fetcher that does not poll:
it keeps one long-lived SSE stream open against the Home Connect cloud
API and renders every state change as it arrives. The reason is the
API's budget: 1,000 requests per day per (client_id, user) — a 15 s
poll loop alone would need ~5,760. Opening the event channel costs one
request, the messages on an open stream are free, and the official docs
mandate it ("polling for state changes shall be limited to a minimum").
A snapshot request (status + active program) is only sent when the
stream is (re)established; between events the module interpolates the
remaining time locally (the API's Auto-Counting) and freezes it on
Pause/ActionRequired.

The stream seam is guarded like every fetcher (ADR-0001): a dropped
connection, an expired access token or an unreachable cloud keeps the
last data on the panel (marked offline), reconnects on a backoff ladder
(5 s doubling up to 300 s, reset after a successful run) and can never
kill the display child. The client owns the reconnection; the module
only receives merged full-state updates.

Local HTTP polling stays the default for sources without a budget
(Moonraker/fluidd) and local APIs; the event-stream client is the
pattern for cloud APIs with request quotas (Home Connect, and anything
similar that follows).

## Considered options

- Polling on a long interval (e.g. 80 s): rejected — a 15-minute status
  display that is up to 80 s stale needs 1,080 requests/day just for
  itself; one reconnect storm against the quota and the module goes
  dark for the rest of the day.
- WebSocket: rejected — Home Connect offers none; the documented push
  channel is SSE.
- One poll on module switch and no live updates: rejected — the slot
  would show a program that finished minutes ago; the whole point of
  the module is the live countdown.
