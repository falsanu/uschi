# New modules ship everywhere: web frontend, webserver route and the native apps' shared catalog

A display module is only done when every surface can start it: the web
UschiConfigurator button, the webserver's SERVICES route table, and the
native apps' module list. The native apps (iOS UschiApp and macOS
UschiMenuBar) do not keep their own lists - both compile the shared
`ServiceCatalog` from `UschiApp/Sources/Model/ServiceCatalog.swift`, the
deliberate mirror of the web frontend's SERVICE_BUTTONS (decision in
#41). One catalog entry therefore covers both apps; forgetting it means
the module exists on the Pi but cannot be started from an iPhone or the
Mac's menu bar (#30's spotify button initially shipped exactly that
gap). An app that ships a change through the catalog bumps its bundle
version per ADR-0004 - a shared-catalog entry touches both apps, so
both bump together.

## Considered options

- Per-app lists (iOS one, macOS another): rejected - two places to
  forget, and the checkmark-in-picker pattern proved both apps want the
  same entries.
- Generating the catalog from the webserver at runtime: rejected - the
  apps must work before the Pi answers; a checked-in list keeps them
  self-contained and testable offline.
