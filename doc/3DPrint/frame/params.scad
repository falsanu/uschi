// Uschi LED-Rahmen: alle Maße an einer Stelle (Issue #72).
// Koordinaten: X = Breite, Y = Höhe (0 = unten), Z = Tiefe (0 = Vorderkante, wächst nach hinten).

/* [Panels] */
panel_size  = 160;   // ein Panel, Breite = Höhe (64 px × 2,5 mm)
panel_depth = 15;    // Dicke inkl. Rückseite
cols = 3;
rows = 2;
fit  = 0.4;          // Luft rundum zwischen Panelfeld und Rahmen

/* [Rahmen] */
rim     = 20;        // Abstand Panelkante bis Außenkante (Schattenfuge + Rahmenfläche)
depth   = 80;        // Gesamttiefe ab Rahmenvorderkante (Strebe 16 mm über Connectoren + Netzteil 37 mm)
wall    = 3;         // Außenwand
face_t  = 3;         // Stärke der sichtbaren Rahmenfläche vorne
shadow  = 4;         // Schattenfuge zwischen Panelkante und Rahmen
return_t = 3;        // Innenwand der Schattenfuge
proud   = 0;         // Überstand des Panels vor der Rahmenvorderkante (0 = bündig)
accent_w     = 1.5;  // farbiger Akzentstreifen in der Rahmenfläche (0 = keiner)
accent_inset = 3;    // Abstand des Streifens von der Außenkante
accent_d     = 0.6;  // Tiefe der Einlage (erste Druckschichten in Akzentfarbe)
ledge   = 3;         // Halteleiste hinter dem Panel
ledge_in = 16;       // wie weit die Halteleiste über die Panelrückseite greift

/* [Messingeinsätze, geschätzt aus Foto, per Testschablone korrigieren] */
insert_inset = 9.5;          // gemessen: Lochmitte bis Panelkante
insert_spacing = 96.4;       // gemessen: Abstand der zwei Einsätze einer Kante
insert_along = [(panel_size - insert_spacing) / 2, (panel_size + insert_spacing) / 2]; // gemessen 32 mm von der Ecke = mittig
screw_d      = 3.4;          // M3 Durchgang (Laschen)
insert_hole_d = 3.8;         // M3 in die Messingeinsätze: ±0,4 mm Luft quer zur Kante
slot_len     = 4;           // Langloch entlang der Kante: ±2 mm

/* [Wandaufhängung] */
key_x       = [60, cols * panel_size - 60]; // Schlüssellöcher im oberen Flansch des Rahmens

/* [Füße] */
foot_x      = [100, 380];  // Lage der Füße entlang der Unterkante
foot_back   = 60;          // so weit ragt ein Fuß hinter den Rahmen
foot_h      = 12;
foot_w      = 30;
m4_insert_d = 5.6;         // Loch für M4-Einschmelzmutter
m4_d        = 4.5;

/* [Querstrebe] */
strut_y     = insert_along[1]; // Linie der oberen Einsätze an den Seitenkanten der unteren Panelreihe (Schwerpunkt tief)
strut_lift  = 16;          // Abstand Panelrückseite bis Strebe: Connector samt gebogener Kabel 14 mm + 2 mm Luft
strut_t     = 5;
strut_w     = 110;         // Breite der Platte (in Y): unten Pi/Netzteil, oben Klemmleisten
pi_stack_h  = 40;          // Höhe Pi 5 + Matrix-HAT ab Platine (Annahme, nachmessen)
pi_standoff = 5;
psu_size    = [190, 52, 37];
tb_size     = [107.3, 21.5, 16]; // Klemmleiste TB-1510, gemessen
tb_pitch    = 94.7;        // Lochabstand der Klemmleiste, gemessen

/* [Fugenverbinder] */
knot_pad    = 2;           // Auflage-Pads unter jedem Loch (Abstand zu Bauteilen auf der Panelrückseite)
knot_t      = 4;           // Plattenstärke
knot_h      = knot_pad + knot_t;

/* [Abgeleitet] */
field_w = cols * panel_size;               // 480
field_h = rows * panel_size;               // 320
outer_w = field_w + 2 * rim;               // 520
outer_h = field_h + 2 * rim;               // 360
panel_z = -proud;                          // Vorderseite der Panels (vor dem Rahmen)
back_z  = panel_z + panel_depth;           // Rückseite der Panels
split_x = field_w / 2;                     // Stoß oben/unten
split_y = field_h / 2;                     // Stoß links/rechts (= Panelfuge)

$fn = 48;
