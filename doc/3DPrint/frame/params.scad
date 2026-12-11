// Uschi LED-Rahmen: alle Maße an einer Stelle (Issue #72).
// Koordinaten: X = Breite, Y = Höhe (0 = unten), Z = Tiefe (0 = Vorderkante, wächst nach hinten).

/* [Panels] */
panel_size  = 160;   // ein Panel, Breite = Höhe (64 px × 2,5 mm)
panel_depth = 15;    // Dicke inkl. Rückseite
cols = 3;
rows = 2;
fit  = 0.4;          // Luft rundum zwischen Panelfeld und Rahmen

/* [Rahmen] */
rim     = 20;        // sichtbarer Rand vorne
depth   = 70;        // Gesamttiefe
wall    = 3;         // Außenwand
lip     = 3;         // Frontblende
glass   = 3;         // Nut für Rauchglas (Dicke)
glass_overlap = 6;   // wie weit die Scheibe unter die Blende greift
guide   = 2;         // Führungswand direkt am Panelrand
ledge   = 3;         // Halteleiste hinter dem Panel
ledge_in = 16;       // wie weit die Halteleiste über die Panelrückseite greift

/* [Messingeinsätze, geschätzt aus Foto, per Testschablone korrigieren] */
insert_inset = 10;          // Abstand Lochmitte von der Panelkante
insert_along = [35, 125];   // Positionen entlang jeder Kante, von links bzw. unten
screw_d      = 3.4;         // M3 Durchgang
slot_len     = 6;           // Langloch-Länge entlang der Kante (Toleranz)

/* [Abgeleitet] */
field_w = cols * panel_size;               // 480
field_h = rows * panel_size;               // 320
outer_w = field_w + 2 * rim;               // 520
outer_h = field_h + 2 * rim;               // 360
glass_z = lip;                             // Scheibe liegt direkt hinter der Blende
panel_z = lip + glass;                     // Vorderseite der Panels
back_z  = panel_z + panel_depth;           // Rückseite der Panels
split_x = field_w / 2;                     // Stoß oben/unten
split_y = field_h / 2;                     // Stoß links/rechts (= Panelfuge)

$fn = 48;
