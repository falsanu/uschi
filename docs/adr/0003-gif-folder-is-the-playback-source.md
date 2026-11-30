# The GIF folder is the playback source, Giphy only fills it

The `pixelgifs` module plays animated GIFs exclusively from a local folder
(`PIXEL_GIF_FOLDER`, default `display/data/pixelgifs/`). When
`GIPHY_API_KEY` is set, a module start does one search call and downloads
the missing hits into that folder (download-to-cache); the draw loop never
touches the network. Decided in the #27 refinement (grilling session).

## Considered options

- Live-streaming (fetch and decode from Giphy during playback): deferred —
  the draw loop would depend on the network, the guards (ADR-0001 / #17)
  would get much harder, and the Giphy beta key's rate limit would bind
  the frame rate. Specced as its own follow-up: #34, to be refined before
  implementation.
- Local folder only, manual curation like `imageslider`: rejected — the
  Giphy search field in the frontend is the primary interaction; without
  a fill the module goes stale.

## Consequences

- One API call per module start, zero during playback; a dead network can
  at worst darken the panel, never stall or kill the display child.
- Downloads land as `giphy-<query-slug>-<gif-id>.gif`: the file name
  carries both the dedupe key (the gif id) and the query tag, so a query
  switch deletes exactly the other queries' downloads; hand-picked GIFs
  (no `giphy-` prefix) are never touched.
- The folder is deploy-excluded (`data/` rsync exclude): syncs never
  overwrite or delete it; the module creates it on the Pi.
- The frontend-persisted query (`data/pixelgifs-query.json`) wins over
  `GIPHY_QUERY`; a module respawn picks the fresh file up, which is how
  "searching means showing" works.
- Live-streaming (#34) has its seam: everything behind the folder stays
  as-is, only the fill step before playback gets replaced.
