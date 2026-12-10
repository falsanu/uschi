# Die .env auf dem Pi wird nur gesichert bearbeitet: Backup vorher, zeilengenau immer

Die `.env` auf dem Pi (`/opt/uschi2026/.env`) ist der einzige Speicherort für Konfiguration und Secrets (API-Keys, Token, Feed-URLs) — sie wird nie synchronisiert und existiert in keinem Git. Am 10.12.2026 hat ein Agent beim Setzen von Test-Werten mit `tee` die ganze Datei überschrieben statt zu ergänzen; Module ohne ihre Env-Konfiguration registrierten sich still und bekamen nur noch „Unknown module" — wiederherstellbar war das alles nur dank eines manuellen Backups (`.env.bak-unifi`).

Entschieden:

- **Vor jeder Änderung** an der `.env` — egal ob Agent oder Mensch — wird eine Kopie angelegt: `.env.bak-YYYY-MM-DD-HHMM` (oder mit Anlass-Suffix, wie die bisherigen `.env.bak-<anlass>`). Existiert schon ein Backup von vor weniger als einer Stunde, reicht das.
- **Agenten bearbeiten die Datei ausschließlich zeilengenau**: `sed -i` für bestehende Zeilen, `tee -a` (oder `>>`) zum Anhängen. Ganze-Datei-Schreiber wie `> datei` oder `tee datei` ohne `-a` sind verboten.
- **Nach jeder Änderung** prüft der Ausführende das Ergebnis (`diff` gegen das Backup bzw. `grep` auf die gesetzten Zeilen) — eine verlorene Zeile fällt sonst erst auf, wenn ein Modul nicht mehr startet.
