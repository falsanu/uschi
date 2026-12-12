// Fugenverbinder für die inneren Panelfugen (Issue #72), ersetzt die alten Connector.
// Alles wird in die Messingeinsätze geschraubt, die an den Innenkanten der Panels liegen:
//   knot  Knotenplatte an jeder Fugenkreuzung (2×): fasst die 8 Einsätze der vier angrenzenden Panels
//   tab   Fugenlasche an den Enden der Fugen (6×): fasst die 2 Einsätze links/rechts bzw. ober/unterhalb der Fuge
// Teil wählen mit -D 'part="..."': knot, tab (druckfertig, Pads nach oben), seams (Vorschau)
include <params.scad>

part = "seams";
E = 0.01;
a0 = insert_along[0];  // 31.8
a1 = insert_along[1];  // 128.2
i0 = insert_inset;     // 9.5

// Lochbild um eine Kreuzung bei (0,0)
knot_holes = [
    for (sx = [-1, 1], sy = [-1, 1]) each [
        [sx * i0, sy * (panel_size - a1)],     // Seitenkanten, Abstand 31.8 von der Fuge
        [sx * (panel_size - a1), sy * i0],     // Ober-/Unterkanten
    ]
];

module holes(pts, h) { for (p = pts) translate([p[0], p[1], -1]) cylinder(d = insert_hole_d, h = h + 2); }

module knot_shape() {
    r = panel_size - a1 + 7;   // reicht bis über die äußeren Löcher
    difference() {
        offset(r = 6) offset(delta = -6) square(2 * r, center = true);
        // Fenster in der Mitte, spart Material und lässt Luft an die Panels
        rotate(45) square(r * 0.9, center = true);
    }
}

module knot() {
    difference() {
        union() {
            for (p = knot_holes) translate([p[0], p[1], 0]) cylinder(d = 9, h = knot_pad + E);
            translate([0, 0, knot_pad]) linear_extrude(knot_t) knot_shape();
        }
        holes(knot_holes, knot_h);
    }
}

// Lasche über eine Fuge bei x = 0, Löcher bei ±i0
module tab() {
    pts = [[-i0, 0], [i0, 0]];
    difference() {
        union() {
            for (p = pts) translate([p[0], p[1], 0]) cylinder(d = 9, h = knot_pad + E);
            translate([0, 0, knot_pad]) linear_extrude(knot_t) offset(r = 4) square([2 * i0 + 2, 6], center = true);
        }
        holes(pts, knot_h);
    }
}

// Lage im Panelfeld
function knot_centers() = [for (c = [1 : cols - 1], r = [1 : rows - 1]) [c * panel_size, r * panel_size]];
function tab_places() = [
    for (c = [1 : cols - 1], y = [a0, field_h - a0]) [c * panel_size, y, 0],            // senkrechte Fugen, oben/unten
    for (r = [1 : rows - 1], x = [a0, field_w - a0]) [x, r * panel_size, 90],           // waagerechte Fuge, links/rechts
];

module seams_assembled() {
    for (k = knot_centers()) translate([k[0], k[1], back_z]) knot();
    for (t = tab_places()) translate([t[0], t[1], back_z]) rotate(t[2]) tab();
}

if (part == "seams") color("#50a0e0") seams_assembled();
else if (part == "knot") translate([0, 0, knot_h]) mirror([0, 0, 1]) knot();
else if (part == "tab")  translate([0, 0, knot_h]) mirror([0, 0, 1]) tab();
