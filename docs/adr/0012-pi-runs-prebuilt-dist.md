# Der Pi startet nur fertig gebaute dist-Verzeichnisse: kein tsc auf dem Raspberry

Bis Dezember 2026 hat `deploy/push.sh` die Quellen auf klaus synchronisiert und dort `npm run build` (also `tsc`) für die Backend-Workspaces ausgeführt; `bootstrap-pi.sh` hat dafür auch alle devDependencies installiert. Ein Build-Fehler in `@uschi/shared` hat so einen Deploy mittendrin abbrechen lassen, nachdem die Quellen schon auf dem Pi lagen (#1).

Entschieden:

- **Gebaut wird auf dem Entwicklungsrechner** (`deploy/build-local.sh`): `@uschi/shared`, `@uschi/renderer`, `uschi-display`, `uschi-cli` und das Frontend. Schlägt ein Build fehl, wird nichts übertragen.
- **Jedes `dist/` geht als eigener rsync-Lauf mit `--delete`** auf den Pi (`DIST_DIRS` in `deploy/config.sh`). Der Quell-Sync läuft weiter ohne `--delete`, damit Laufzeit-Daten auf dem Pi (`data/`, Caches) sicher bleiben; ein alter Build-Rest in `dist/` (etwa ein gelöschter oclif-Befehl) verschwindet dagegen.
- **Auf dem Pi nur `npm install --omit=dev`**, und nur wenn sich `package.json`/`package-lock.json` geändert haben (`deploy/install-deps.sh`). Kein TypeScript, keine devDependencies.
- **Native Module bleiben die Ausnahme**: `rpi-led-matrix` wird bei diesem Install per node-gyp für ARM gebaut. Dafür installiert `bootstrap-pi.sh` `build-essential` und `python3`.
- Laufzeit-Abhängigkeiten stehen in `dependencies`, nicht in `devDependencies` — z. B. `tslib` in `uschi-cli` (wegen `importHelpers`).

Folge: Ein Deploy bricht bei Typfehlern lokal ab, bevor klaus etwas sieht. Der Startbefehl (`uschi2026.service`, `node .../bin/run webserver`, Display-Child aus `display/dist`) bleibt unverändert.
