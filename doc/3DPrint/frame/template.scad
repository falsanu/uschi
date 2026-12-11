// Testschablone für das Lochbild der Messingeinsätze (Issue #72, Schritt 1).
// Auf die Rückseite eines Panels legen, Außenkanten bündig. Wo ein Loch nicht
// mittig über einem Einsatz sitzt: Versatz messen und insert_inset / insert_along
// in params.scad korrigieren. Die Ecken sind ausgespart, weil dort die Connector sitzen.
include <params.scad>

thick  = 1.2;
strip  = 24;   // Breite des Rahmens der Schablone
corner = 30;   // Aussparung an den Ecken
hole_d = 2;    // klein, damit man den Versatz zum Einsatz gut sieht

points = [
    for (a = insert_along) each [
        [a, insert_inset], [a, panel_size - insert_inset],
        [insert_inset, a], [panel_size - insert_inset, a],
    ]
];

// Innenring verbindet die vier Leisten, weil die Ecken ausgespart sind
module inner_ring() {
    difference() {
        translate([strip - 3, strip - 3, 0]) cube([panel_size - 2 * (strip - 3), panel_size - 2 * (strip - 3), thick]);
        translate([strip + 4, strip + 4, -1]) cube([panel_size - 2 * (strip + 4), panel_size - 2 * (strip + 4), thick + 2]);
    }
}

inner_ring();
difference() {
    cube([panel_size, panel_size, thick]);
    translate([strip, strip, -1]) cube([panel_size - 2 * strip, panel_size - 2 * strip, thick + 2]);
    for (x = [0, panel_size - corner], y = [0, panel_size - corner])
        translate([x - 0.01, y - 0.01, -1]) cube([corner + 0.02, corner + 0.02, thick + 2]);
    for (p = points) translate([p[0], p[1], -1]) {
        cylinder(d = hole_d, h = thick + 2);
        // Ring mit 3 mm Radius als Ablesehilfe: Einsatz innerhalb = ±3 mm genau
        difference() {
            translate([0, 0, thick + 1 - 0.4]) cylinder(r = 3.3, h = 1);
            translate([0, 0, thick + 1 - 0.5]) cylinder(r = 2.9, h = 2);
        }
    }
    // Beschriftung, damit klar ist, welche Kante wohin gehört
    translate([panel_size / 2, panel_size - strip / 2 - 3, thick - 0.4])
        linear_extrude(1) text("OBEN #72", size = 5, halign = "center");
    translate([panel_size / 2, strip / 2 - 3, thick - 0.4])
        linear_extrude(1) text("unten", size = 5, halign = "center");
}
