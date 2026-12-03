# One version, bumped only in the root package.json

Uschi's version lives in exactly one place: the `version` field of the
root `package.json`. It is the version every surface reports — the
`/api/status` endpoint reads it at request time, the web frontend's
footer and the display's status module show what that endpoint (or the
same file) provides, and the iOS app's bundle version
(`CFBundleShortVersionString`) tracks it. The workspace packages
(`Uschi`, `display`, `renderer`, `shared`) were aligned to 1.0.0 once
(#44); they are never bumped individually again.

Bumps follow semver, oriented at what the system exposes:

- REST/Socket API changes (breaking) — **major**
- new modules or features — **minor**
- fixes — **patch**

The bump happens in the same PR as the issue that earned it. The root
`package.json` is the only file that is *decided*; the workspace
`package.json`s are carried along mechanically in the same commit so no
two files ever disagree. Every issue implementation bumps the version
per semver — an issue that ships no observable change (docs-only) is
exempt.

## Considered options

- Per-package versions that drift apart: rejected — frontends would
  have to pick which number is "the Uschi version", and the numbers
  would disagree.
- A hardcoded version string per frontend: rejected — it goes stale on
  the first forgotten update and needs a rebuild per bump.

## Consequences

- `GET /api/status` is the single source of truth for frontends; no
  frontend ships a baked-in version.
- Every workspace `package.json` follows the root version mechanically in
  the same PR; nobody bumps a workspace version individually.
- Every issue implementation bumps the version per semver; nothing to
  bump means the issue was docs-only.
- The first bump after the 1.0.0 baseline happens with the next
  completed issue, not with #44 itself.
- The iOS bundle version follows the Uschi version. Should Uschi ever
  be distributed via the App Store/TestFlight with its own review
  cadence, this ADR must be updated first: the app would get its own
  version, decoupled from the backend's.
