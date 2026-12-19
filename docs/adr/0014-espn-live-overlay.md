# Livescore: ESPN-Live-Stand über dem OpenLigaDB-Spieltag (#102)

Issue #102 will Livescores für bl1/bl2 und den Lieblingsverein im
Status-Footer. Im Grilling (Q1) galt: OpenLigaDB bleibt, solange Tore mit
höchstens ~5 min Verzug ankommen, sonst eine andere Quelle per ADR.

Messung am 2026-12-19 (St. Pauli – Hertha, Karlsruhe – Dresden,
Wolfsburg – Bielefeld, 2. Liga, Anpfiff 13:00): um 13:35 standen bei
ESPN 0:1, 1:2 und 1:1 in der 35. Minute, bei OpenLigaDB alle drei auf
0:0, `lastUpdateDateTime` vom 5. November. OpenLigaDB ist für diese
Spiele also nicht live und fällt durch.

Freie Alternativen (Recherche 2026-12-19): football-data.org liefert im
kostenlosen Plan nur verzögerte Stände, API-Football hat 100 Anfragen pro
Tag (zu wenig für 60-s-Takt), TheSportsDB-Live nur mit Premium,
Sportmonks / API Ninjas / TheStatsAPI kostenpflichtig. Einzig das
öffentliche ESPN-Scoreboard
(`site.api.espn.com/apis/site/v2/sports/soccer/ger.1|ger.2/scoreboard`)
ist ohne Schlüssel und minutengenau live.

Entschieden:

- **OpenLigaDB bleibt der Spieltag** (deutsche Namen, Anstoßzeiten,
  Endergebnisse, Tabelle und Torschützen aus #78). ESPN wird nur
  **darübergelegt**: für jedes Spiel, das angepfiffen ist und bei
  OpenLigaDB noch kein Endergebnis hat, kommen Spielstand, Status
  (`pre`/`in`/`post`) und Spieluhr (`37'`, `HT`, `90'+3'`) von ESPN
  (`display/src/modules/espn.ts`).
- **Zuordnung** über Anstoßzeit plus ein gemeinsames Namenswort (ESPN
  benennt englisch: „Bayern Munich", „Cologne"); sonst das einzige
  Spiel mit derselben Anstoßzeit. Unzugeordnete Spiele behalten die
  OpenLigaDB-Daten.
- **Pro Tag eine Anfrage** (`?dates=YYYYMMDD`, ein Bereich wird mit 400
  abgelehnt), nur für Tage mit einem laufenden Spiel, im 60-s-Takt des
  Spielfensters.
- **Spielminute statt „live"** im Footer, weil ESPN sie liefert
  (Q4 revidiert): `St. Pauli 0:1 Hertha 37'`.
- **Guarded** (ADR-0001): fällt ESPN aus, gelten die OpenLigaDB-Daten
  und die Uhr-Logik (Spielfenster ≤ 2,5 h) weiter.

Risiko: Die ESPN-Schnittstelle ist inoffiziell und undokumentiert und kann
sich ohne Ankündigung ändern. Deshalb nur als Overlay, nie als einzige
Quelle; bricht sie weg, zeigt Uschi den OpenLigaDB-Stand wie vorher.
