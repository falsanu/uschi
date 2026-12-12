# Vokabel-Modul `vocab`: pro Kind Englisch/Französisch lernen auf dem Display (#97)

Issue #97 fordert: Vokabeln lernen, für jedes Kind getrennt, auf Englisch und
Französisch. Die Anton-App kann nicht angebunden werden (läuft auf
Tablets/Handys, nicht auf dem Pi-Display) — stattdessen generiert die bereits
vorhandene Mistral-Verbindung (`display/src/mistral.ts`, `MISTRAL_API_KEY` /
`MISTRAL_MODEL`) die Wortpaare.

Entschieden:

- **Eigenständiges Display-Modul, Route `vocab`** — nicht in der
  `hud`-Rotation, Start manuell bzw. über Web-UI/API (analog zu `video`).
- **Wortpaare via Mistral, beide Richtungen**: pro Runde werden n Wortpaare
  DE ↔ EN bzw. FR generiert, die Anzeige wechselt die Richtung. Der Prompt
  enthält pro Kind und Sprache die Klassenstufe (z. B. „Englisch, 4. Klasse"),
  damit der Wortschatz passt. Nur Wortpaare, keine Beispielsätze.
- **Themenliste im Repo**, generierte Paare werden lokal gecacht
  (`data/vocab-cache.json`), damit wiederholte Anzeigen keine Token-Kosten
  verursachen.
- **Anzeige**: n Wörter untereinander, die Übersetzungen verdeckt daneben.
  Alle m Sekunden wird eine Übersetzung aufgelöst; ein 1-px-Balken schrumpft
  als Countdown bis zur nächsten Auflösung.
- **Kinder**: eigene Env-Liste `VOCAB_KIDS` (Komma-getrennt, analog
  `UNTIS_KIDS`). **Kein Fallback** auf `UNTIS_KIDS` — ohne `VOCAB_KIDS` zeigt
  das Modul „keine Kinder konfiguriert".
- **Persistenz pro Kind**: eine Datei `data/vocab-<kind>.json` mit gesehenen
  Wörtern pro Sprache, „Noch-mehr-lernen"-Flags, Settings (n, m) und
  Klassenstufe pro Sprache.
- **Verwaltung über gemeinsame API** (Web-UI-Seite `/vocab` und iOS-App
  `UschiApp` gegen dieselbe HTTP-API): pro Kind Vokabeln löschen (= aus der
  Seen-Liste entfernen, das Wort kann wiederkommen) und als „muss ich noch
  mehr lernen" markieren (= Prioritäts-Pool, erscheint häufiger). n, m und
  Sprache sind pro Kind im Web-UI **und** in der App einstellbar.

Folge: Das Modul ist unabhängig von Untis — auch Kinder ohne Untis-Zugang
können Vokabeln lernen. Die Mistral-Kosten bleiben durch den lokalen Cache
niedrig; ohne `MISTRAL_API_KEY` zeigt das Modul einen Hinweis statt Wörtern.
