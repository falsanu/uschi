# Step 5 (ESM-Migration, Issue #11) — geparkter Stand

Branch `vibe/esm-migration`, Basis `main@eedaca8`. Geparkt, damit die
Modul-PRs (#21, #24, #25, #28) zuerst auf main gehen können. Beim
Wiedereinstieg: auf den dann aktualisierten `main` rebasen und hier
weitermachen.

## Aktueller Stand

Noch KEINE Code-Änderungen. Der Branch enthält bislang nur diese Notiz.
Was schon erledigt ist, ist Rekonnaissance und eine verifizierte
Baseline:

- `npm install` im Worktree läuft nur mit `--ignore-scripts`: der
  Native-Build von `rpi-led-matrix` scheitert off-Pi (macOS, node-gyp).
  Der Haupt-Checkout hat ebenfalls kein gebautes `build/Release`-Binary —
  `--ignore-scripts` ist hier die richtige Install-Art, Native-Build
  passiert nur auf dem Pi.
- Baseline grün: `npm run check` (tsc-Build aller Workspaces + vitest
  `@uschi/renderer`, `@uschi/shared`, `uschi-display`) — 89 Tests,
  10 Dateien, alle bestanden (Stand Basis-Commit eedaca8).
- Issue #11 (Tasks + Verification) und Issue #5 (Migration-Map,
  Smoke-Checklist, Entscheidungen) gelesen.

## Was beim Wiedereinstieg zu tun ist (Reihenfolge empfohlen)

1. Rebase auf den aktualisierten `main` (Modul-PRs #21 Wetterwoche,
   #24 Wort des Tages, #25 Witz des Tages, #28 Watch Faces ändern
   dieselben display-Dateien — Konflikte erwarten und Dateiliste
   danach NEU scannen).
2. `npm install --ignore-scripts` (falls frisch) und Baseline-Check.
3. Migration in dieser Reihenfolge (blättert von innen nach außen):
   `packages/shared` → `packages/renderer` → `display` → `Uschi`.
4. Je Paket: `"type": "module"`, tsconfig `module: "NodeNext"` /
   `moduleResolution: "NodeNext"`, exports map (siehe unten),
   `__dirname` → `import.meta.dirname`, relative Imports um `.js`
   erweitern.
5. Frontend (siehe Fallstricke) — bewusst NICHT NodeNext.
6. Builds + Tests, Node-Smoke (siehe Verifikation), dann PR.

## Gesammelte Fakten aus der Rekonnaissance

### CJS-Reste (komplette Liste, Stand eedaca8)

- `display/src/index.ts` — 3× `__dirname` (`dataDir`,
  `runtimeDataFile`, `loadLessonPlans`)
- `display/src/modules/fluidd.ts:146` — 1× `__dirname`
  (Thumbnail-Cache)
- `packages/shared/src/index.ts` — `__dirname` in `assetPath()`
- `packages/renderer/test/bdf.test.ts:6` — `__dirname`
- `Uschi/src/commands/webserver/index.ts` — der CJS-Interop-Shim
  `const { Server } = require("socket.io")` (Zeile 14) plus 2×
  `__dirname` (Zeilen 105, 144; Zeile 142 erklärt die Pfad-Logik:
  `Uschi/dist/commands/webserver` → 4× hoch = Repo-Root)
- `Uschi/bin/run` — oclif-Bootstrap komplett in CJS (`require`)
- `Uschi/test/helpers/init.js` — CJS, konfiguriert `ts-node`
  (`TS_NODE_PROJECT`); gehört zur mocha-Test-Infrastruktur des CLI

Wichtig: `__dirname` ist überall durch `import.meta.dirname`
(Node ≥ 20.11; `.nvmrc` sagt 26) ersetzbar, denn dist- und
src-Baum haben jeweils dieselbe Tiefe (z. B. `display/dist/index.js`
und `display/src/index.ts` liegen gleich tief, `packages/shared/dist`
und `src` ebenso). Keine Pfad-Anpassung nötig, nur der Mechanismus.

### Cross-Paket-Imports → exports maps nötig

- `@uschi/renderer` (Root) — viele display-Dateien
- `@uschi/renderer/dist/real` — nur `display/src/index.ts`
- `@uschi/shared` (Root) — display-Module + `packages/shared/src`
  (Achtung: shared importiert renderer-TYPEN und renderer importiert
  `@uschi/shared/dist/config` — die Pakete sind zirkulär verschränkt;
  unter NodeNext sauber via exports map auflösen:
  `@uschi/shared` → `./dist/index.js`, `./config` →
  `./dist/config.js`; `@uschi/renderer` → `./dist/index.js`,
  `./real` → `./dist/real.js`; danach die zwei `dist/`-Imports in
  den Quellen auf die neuen Subpaths umstellen)
- Spawn-Pfade bleiben unberührt: ServiceManager/DrawService spawnen
  `node ../display/dist/index.js --module=…` (relativ zum cwd des
  Host-Prozesses) — das funktioniert unter ESM unverändert, sobald
  `display` `"type": "module"` hat.

### Verifikation hier (off-Pi möglich)

- `npm run check` (alle tsc-Builds + vitest)
- Node-Smoke: `node display/dist/index.js --module=unknown` muss
  sauber den "Unknown module"-Fehlerpfad nehmen (beweist, dass der
  Spawn-Pfad unter ESM lädt, ohne Hardware zu brauchen)

## Fallstricke für den Wiedereinstieg

1. **oclif v2 ist das größte Risiko.** `Uschi` ist ein oclif-v2-CLI
   (`@oclif/core ^2`). oclif core 2.x lädt Commands per `require()`
   und ist selbst CJS — ESM-Output in `Uschi/dist` würde den CLI-Start
   vermutlich brechen. Optionen: `@oclif/core` auf ^4 (ESM-Support)
   heben (Ripple-Effekt auf plugin-help/plugins, oclif-DevDeps) ODER
   `Uschi` als einziges CJS-Paket führen (Abweichung vom Issue-Text,
   im PR begründen). Das ist beim Wiedereinstieg ZUERST zu
   entscheiden. `bin/run` muss in jedem Fall mit.
2. **Frontend: NICHT NodeNext setzen.** Frontend ist bereits
   `"type": "module"`, aber ein Vite-Bundle: `moduleResolution: "Node"`
   (deprecated) → auf `"bundler"` wechseln, nicht auf NodeNext —
   NodeNext würde `.js`-Endungen auf alle relativen Imports erzwingen
   (großer mechanischer Diff ohne Nutzen für einen Browser-Build).
   Abweichung vom wörtlichen Issue-Text im PR dokumentieren.
3. **`tsx` ist NICHT wirklich da.** Issue #11 sagt „tsx ist seit
   Step 2 vorhanden" — stimmt für den aktuellen Baum nicht: kein
   Paket deklariert tsx; nur der package-lock enthält veraltete
   Einträge (siehe Punkt 5), und `Uschi` hat noch `ts-node` +
   mocha. Beim Wiedereinstieg prüfen, welche CJS-Interop-Shims
   tatsächlich gemeint sind — gefunden habe ich nur den
   socket.io-Shim in der webserver. Ggf. tsx als devDep nachziehen.
4. **vitest + `__dirname`:** `packages/renderer/test/bdf.test.ts`
   nutzt `__dirname` und läuft heute grün (vitest transformiert).
   Bei der ESM-Umstellung auf `import.meta.dirname` oder
   `fileURLToPath(import.meta.url)` umstellen und die anderen
   Paket-Tests nach `__dirname`/`require` durchsuchen (heute nur
   diese eine Fundstelle in den Tests).
5. **package-lock.json enthält Leichen:** Einträge für `Hud`,
   `HudSchool` etc. (extraneous, aus der Pre-Workspaces-Ära) stehen
   noch im Lock. Bei `npm install` nicht „reparieren", sondern nur
   die Lock-Änderungen committen, die aus den echten
   Paket-Änderungen entstehen — sonst riesiger Diff-Staub.
6. **NodeNext verlangt explizite `.js`-Endungen** auf allen
   relativen Imports in shared/renderer/display (Uschi siehe
   oclif-Entscheidung). Großer mechanischer Diff — am besten pro
   Paket in einem Zug, danach sofort bauen+testen.
7. **Native-Module unter ESM auf dem Pi 5 sind hier NICHT
   prüfbar** (canvas, rpi-led-matrix). Rest-Risiken gehören als
   Checklistpunkte in den PR-Body, damit der Nutzer sie auf der
   Smoke-Checklist aus #5 abhakt: native lädt unter ESM, Module
   starten flackerfrei 30 s, Message- und Draw-Roundtrip,
   Host-Logs sauber.
