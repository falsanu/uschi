# LED-Rahmen (Issue #72)

Parametrischer Rahmen für die 3×2 LED-Matrix (6 Panels à 160×160 mm), gedruckt auf dem Snapmaker U1 (270×270 mm).

Stil: Das Panel soll im Rahmen schweben. Es liegt bündig mit der Rahmenvorderkante, ringsum läuft eine 4 mm breite Schattenfuge, und gehalten wird es nur von hinten. Sichtbar bleiben 16 mm Rahmenfläche.

| Datei | Inhalt |
| --- | --- |
| `params.scad` | alle Maße: Panel, Rand, Tiefe, Lochbild der Messingeinsätze |
| `template.scad` | Testschablone fürs Lochbild (zuerst drucken) |
| `frame.scad` | Rahmen, Laschen, Füße; Teil per `part` wählen |
| `strut.scad` | Querstrebe (2 Hälften) mit Pi-, Netzteil- und Klemmleistenhalter, Abstandshülsen |
| `stl/` | exportierte Teile |
| `seams.scad` | Fugenverbinder für die inneren Fugen: 2 Knotenplatten (Kreuzungen, je 8 Einsätze) + 6 Laschen (Fugenenden, je 2 Einsätze) |
| `manual/` | Druck-, Zusammenbau- und Installationsanleitung (`index.html`, Bilder aus `steps.scad`) |
| `3mf/` | Ecken samt Akzentstreifen als Zweifarb-3MF (`make_3mf.py`) |
| `all-plates-manual-created.3mf` | fertig belegte Druckplatten für den Snapmaker U1 (Snapmaker Orca): Ecken, Querstrebe und Kleinteile, ohne Füße (`stl/foot.stl`, 2×) und Schablone |
| `preview/` | Vorschaubilder |

## Teile exportieren

```bash
openscad -o stl/template.stl template.scad
for p in corner_bl corner_br corner_tl corner_tr accent_bl accent_br accent_tl accent_tr splice; do openscad -D "part=\"$p\"" -o stl/$p.stl frame.scad; done
```

`part="assembly"` zeigt alles von hinten mit angedeuteten Panels, `part="front"` die Vorderansicht, `part="section"` einen Querschnitt.

## Farbe

Rahmen und Schattenfuge matt schwarz, dazu ein 1,5 mm Akzentstreifen in Uschis Lime (#D3FC03), 3 mm von der Außenkante, 0,6 mm tief eingelegt. Für den Mehrfarbdruck liegt je Ecke eine fertige `3mf/corner_xx.3mf` bereit: ein Objekt mit zwei Teilen (Rahmen schwarz, Akzent lime), im Slicer nur noch dem Teil „Akzent“ das zweite Filament zuweisen. Neu erzeugen mit `python3 make_3mf.py` nach dem STL-Export. `accent_w = 0` in `params.scad` schaltet den Streifen ab.

Fotorealistische Vorschau mit Blender (`render/scene.py`, erwartet `frame.stl`, `accent.stl` und `leds.png` daneben): siehe `preview/render-*.png`.

## Druckhinweise

- Ecken mit der Front nach unten drucken (je 260×180×80 mm). Die Halteleiste hinter dem Panel ragt 20 mm frei nach innen (über Schattenfuge und Panelrand) und braucht dort Stützen.
- Laschen 4× drucken, flach.
- Schablone flach, 1,2 mm.

## Aufbau

1. Schablone auf ein Panel legen. Wenn ein Loch nicht über dem Messingeinsatz sitzt, `insert_inset` / `insert_along` in `params.scad` anpassen und neu exportieren.
2. Vier Ecken um das Panelfeld legen, an den Stößen hinten mit den Laschen und M3-Schrauben verbinden.
3. Halteleiste mit M3-Schrauben in die Messingeinsätze an den Außenkanten schrauben.

Eine Rauchglasscheibe wäre im Schwebe-Stil 480×320 mm groß und säße direkt auf den Panels.

Weitere Teile: `foot.stl` (2×, M4-Senkkopf in Einschmelzmuttern im Rahmen), `strut_left.stl`/`strut_right.stl` (hinter der unteren Panelreihe, damit der Schwerpunkt tief liegt: Pi 4 mit M2.5 auf Abstandshaltern, Netzteil mit zwei Kabelbindern), `spacers.stl` (4 lange + 2 kurze Hülsen unter der Strebe; die kurzen sitzen ganz außen auf der Halteleiste).

Die zwei Schlüssellöcher für die Wand sitzen oben im hinteren Flansch der oberen Ecken, also über dem Schwerpunkt.

Auf der Strebe sitzen außerdem zwei Klemmleisten TB-1510 (5 V und GND für die sechs Panels), je eine pro Hälfte über Pi bzw. Netzteil. Die Strebe liegt 16 mm über der Panelrückseite (Connector samt Kabeln 14 mm), deshalb ist der Rahmen 80 mm tief.

## Fugenverbinder (ersetzen die alten Connector)

Die inneren Fugen werden über die Messingeinsätze an den Innenkanten verschraubt: an jeder der zwei Fugenkreuzungen eine Knotenplatte (`stl/knot.stl`, 8 Schrauben, verbindet alle vier angrenzenden Panels), an den sechs Fugenenden je eine Lasche (`stl/tab.stl`, 2 Schrauben). Zusammen mit dem Rahmen ist damit jeder Einsatz belegt. Platten 4 mm stark auf 2 mm hohen Pads, damit sie nicht auf Bauteilen der Panelrückseite aufliegen. Die inneren Schrauben der Querstrebe gehen durch die Knotenplatten (längere M3 nehmen). Druck: Pads nach oben, ohne Stützen.

## Schrauben (Gewinde der Messingeinsätze 6 mm tief, gemessen)

| Anzahl | Schraube | wofür | greift in den Einsatz |
|---|---|---|---|
| 18 | M3×8 | Rahmen-Halteleiste (3 mm) | 5 mm |
| 24 | M3×10 | Knotenplatten + Fugenlaschen (6 mm) | 4 mm |
| 6 | M3×25 | Querstrebe (Hülse + Platte, 20 mm) | 5 mm |
| 8 + 8 Muttern | M3×12 | Eckverbinder-Laschen | – |
| 4 | M3×10 / Blechschraube 3 mm | Klemmleisten | – |
| 4 + 4 Einschmelzmuttern | M4×16 Senkkopf | Füße | – |
| 4 | M2,5×6 | Pi | – |

Nie länger als Klemmlänge + 6 mm, sonst drückt die Schraube auf die Panelplatine.

## Einkaufsliste

Mengen mit ca. 10–20 % Reserve, Bedarf in Klammern. Edelstahl A2, Innensechskant.

| Menge | Teil | Norm | wofür (Bedarf) |
|---|---|---|---|
| 6 | LED-Panel RGB 64 × 64 Pixel, 160 × 160 mm ([RobotShop](https://eu.robotshop.com/de/products/rgb-vollfarb-led-matrix-panel-2-mm-abstand-64-x-64-pixel-einstellbare-helligkeit)) | – | Anzeige |
| 1 | Raspberry Pi 4 Model B, 4 GB (kein Pi 5: rpi-rgb-led-matrix unterstützt ihn nicht) | – | Steuerung |
| 1 | microSD-Karte ≥ 16 GB ([Reichelt](https://www.reichelt.de/microsdhx-speicherkarte-256gb-sdsqxcd256ggn6ma-p358292.html)) | – | Betriebssystem |
| 1 | HUB75-HAT: Joy-IT Matrix-Controllerboard inkl. Lüfter ([ELV](https://de.elv.com/p/joy-it-matrix-controllerboard-fuer-rgb-led-matrix-inkl-luefter-P251185/)) | – | Panel-Ansteuerung |
| 1 | LED-Netzteil Mean Well LPV-100-5, 5 V / 20 A ([eBay](https://www.ebay.de/itm/310840219652)) | – | Panels |
| 2 | Klemmleiste TB-1510, 10-polig, 15 A, mit Brücken | – | 5 V / GND verteilen |
| 1 | M3-Schraubenset: https://www.amazon.de/dp/B0CY1ZR8XS (je 55× M3×4–12, je 30× M3×14–30, 300 Muttern, 300 Scheiben) | – | alle M3-Schrauben und -Muttern: 18× M3×8, 28× M3×10, 8× M3×12 + 8 Muttern, 6× M3×25 |
| 6 | M4×16 Senkkopf | DIN 7991 / ISO 10642 | Füße (4) |
| 6 | Einschmelzmutter M4, Ø 5,6 mm | – | Füße (4) |
| 6 | M2,5×6 Zylinderkopf | DIN 912 | Pi auf Abstandshalter (4) |
| 5 | Kabelbinder, ca. 200 mm | – | Netzteil (2) |
| 2 | Holzschraube Ø 4 mm + Dübel | – | Wandaufhängung (2) |
