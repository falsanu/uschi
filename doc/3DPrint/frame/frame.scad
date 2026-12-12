// Uschi LED-Rahmen (Issue #72).
// Teil wählen mit -D 'part="..."':
//   assembly    Gesamtansicht mit Panels (nur Vorschau)
//   front       Ansicht von vorn, zusammengebaut
//   corner_bl / corner_br / corner_tl / corner_tr   die vier L-Ecken (druckfertig, Front nach unten)
//   splice      Verbindungslasche (4× drucken)
//   foot        Fuß (2× drucken)
//   accent_bl / accent_br / accent_tl / accent_tr   Akzentstreifen der jeweiligen Ecke (zweite Farbe, gleiche Lage wie corner_*)
//   accent      Akzentstreifen komplett (nur Vorschau)
//   full        ganzer Rahmen in einem Stück (nur Vorschau, passt nicht aufs Bett)
include <params.scad>
use <strut.scad>
use <seams.scad>

part = "assembly";

flange    = 12;   // hinterer Versteifungsflansch, trägt die Laschen
flange_t  = 4;
splice_l  = 50;
splice_hole = 15; // Abstand der Laschenlöcher vom Stoß
seam_cut  = 30;   // Aussparung in der Halteleiste je Seite einer Panelfuge (Connector)
vent_l    = 40;
vent_w    = 5;
cable_d   = 12;

E = 0.01;

// Rechteck in XY von (x0,y0) bis (x1,y1), Z von z0 bis z1
module box(x0, y0, x1, y1, z0, z1) {
    translate([x0, y0, z0]) cube([x1 - x0, y1 - y0, z1 - z0]);
}

// Ring zwischen äußerem Rechteck (Abstand o vom Panelfeld) und innerem (Abstand i), Z von z0 bis z1.
// Positive Abstände liegen außerhalb des Panelfelds, negative innerhalb.
module ring(o, i, z0, z1) {
    difference() {
        box(-o, -o, field_w + o, field_h + o, z0, z1);
        box(-i, -i, field_w + i, field_h + i, z0 - E, z1 + E);
    }
}

// Lochpositionen der Messingeinsätze an den Außenkanten des Panelfelds: [x, y, Kante]
function insert_points() = [
    for (c = [0 : cols - 1], a = insert_along) each [
        [c * panel_size + a, insert_inset, "h"],
        [c * panel_size + a, field_h - insert_inset, "h"],
    ],
    for (r = [0 : rows - 1], a = insert_along) each [
        [insert_inset, r * panel_size + a, "v"],
        [field_w - insert_inset, r * panel_size + a, "v"],
    ],
];

module slot(p, z0, z1) {
    translate([p[0], p[1], z0])
        rotate([0, 0, p[2] == "h" ? 0 : 90])
            hull() for (s = [-1, 1])
                translate([s * slot_len / 2, 0, 0]) cylinder(d = insert_hole_d, h = z1 - z0);
}

// Akzentstreifen: Ring in der Rahmenfläche, als eigener Körper für den Mehrfarbdruck
module accent() {
    if (accent_w > 0) ring(rim - accent_inset, rim - accent_inset - accent_w, 0, accent_d);
}

module frame_full() {
    difference() {
        union() {
            // Außenwand
            ring(rim, rim - wall, 0, depth);
            // Sichtbare Rahmenfläche vorne, endet an der Schattenfuge
            ring(rim, shadow, 0, face_t);
            // Innenwand der Schattenfuge, reicht bis zur Halteleiste
            ring(shadow + return_t, shadow, 0, back_z);
            // Verbreiterter Flansch oben für die Schlüssellöcher, mit 45°-Stütze
            for (kx = key_x) hull() {
                box(kx - 15, field_h + rim - wall - 28, kx + 15, field_h + rim - wall + E, depth - flange_t, depth);
                box(kx - 15, field_h + rim - wall - 1, kx + 15, field_h + rim - wall + E, depth - flange_t - 28, depth - flange_t);
            }
            // Blöcke für die Fußschrauben an der Unterseite
            for (fx = foot_x)
                box(fx - foot_w / 2, -rim + wall - E, fx + foot_w / 2, -rim + wall + 12, back_z + ledge, depth - flange_t - flange);
            // Halteleiste hinter dem Panel, wird in die Messingeinsätze geschraubt
            ring(rim - E, -ledge_in, back_z, back_z + ledge);
            // Hinterer Flansch mit 45°-Fase, damit er ohne Stützen druckbar ist (Front nach unten)
            difference() {
                box(-rim + E, -rim + E, field_w + rim - E, field_h + rim - E, depth - flange_t - flange, depth);
                hull() {
                    i0 = rim - wall;            // unten: bündig mit der Wand
                    i1 = rim - wall - flange;   // oben: Flansch ragt nach innen
                    box(-i0, -i0, field_w + i0, field_h + i0, depth - flange_t - flange - E, depth - flange_t - flange);
                    box(-i1, -i1, field_w + i1, field_h + i1, depth - flange_t, depth + E);
                }
            }
        }
        accent();
        // Langlöcher für die Messingeinsätze
        for (p = insert_points()) slot(p, back_z - E, back_z + ledge + E);
        // Aussparungen für die Connector an den Panelfugen
        for (c = [1 : cols - 1]) {
            x = c * panel_size;
            box(x - seam_cut, fit, x + seam_cut, ledge_in + E, back_z - E, back_z + ledge + E);
            box(x - seam_cut, field_h - ledge_in - E, x + seam_cut, field_h - fit, back_z - E, back_z + ledge + E);
        }
        for (r = [1 : rows - 1]) {
            y = r * panel_size;
            box(fit, y - seam_cut, ledge_in + E, y + seam_cut, back_z - E, back_z + ledge + E);
            box(field_w - ledge_in - E, y - seam_cut, field_w - fit, y + seam_cut, back_z - E, back_z + ledge + E);
        }
        // Lüftungsschlitze oben und unten
        vz = (back_z + ledge + depth - flange_t - flange) / 2;
        for (x = [40 : 60 : field_w - 40]) if (abs(x - split_x) > 30)
            for (y = [-rim - E, field_h + rim - wall - E])
                if (y > 0 || min([for (fx = foot_x) abs(x - fx)]) > 40)
                hull() for (s = [-1, 1])
                    translate([x + s * (vent_l - vent_w) / 2, y, vz])
                        rotate([-90, 0, 0]) cylinder(d = vent_w, h = wall + 2 * E);
        // Schlüssellöcher: Kopf durchs runde Loch, Rahmen absenken, Schaft sitzt oben im Schlitz
        for (kx = key_x) {
            ky = field_h + rim - wall - 20;   // Mitte des runden Lochs
            translate([kx, ky, depth - flange_t - 1]) cylinder(d = 9, h = flange_t + 2);
            hull() for (dy = [0, 10]) translate([kx, ky + dy, depth - flange_t - 1]) cylinder(d = 4.5, h = flange_t + 2);
            // Tasche hinter dem Blech für den Schraubenkopf
            hull() for (dy = [0, 10]) translate([kx, ky + dy, depth - flange_t - 8]) cylinder(d = 11, h = 8 + E);
        }
        // Einschmelzmuttern M4 für die Füße, von unten
        for (fx = foot_x, z = foot_screw_z())
            translate([fx, -rim - E, z]) rotate([-90, 0, 0]) cylinder(d = m4_insert_d, h = 10);
        // Kabelauslass unten rechts
        translate([field_w - 40, -rim - E, depth - flange_t - flange - cable_d / 2 - 4])
            rotate([-90, 0, 0]) cylinder(d = cable_d, h = wall + 2 * E);
        // Löcher für die Laschen im Flansch
        for (p = splice_points()) translate([p[0], p[1], depth - flange_t - flange - E]) cylinder(d = screw_d, h = flange_t + flange + 2 * E);
    }
}

function foot_screw_z() = [back_z + ledge + 10, depth - flange_t - flange - 10];

// Fuß: liegt unter dem Rahmen, ragt nach hinten heraus. Druckfertig: Oberseite nach unten.
module foot() {
    len = depth + foot_back;
    difference() {
        hull() {
            translate([-foot_w / 2, 0, 0]) cube([foot_w, foot_h, len]);
            translate([-foot_w / 2 + 3, -0.01, len - 1]) cube([foot_w - 6, 0.01, 1]);
        }
        for (z = foot_screw_z()) {
            translate([0, -1, z]) rotate([-90, 0, 0]) cylinder(d = m4_d, h = foot_h + 2);
            translate([0, foot_h - 4.5, z]) rotate([-90, 0, 0]) cylinder(d1 = m4_d, d2 = 9.5, h = 4.6); // Senkkopf von unten
        }
    }
}

// Mitte des Flanschs an jedem Stoß, plus Richtung des Stoßes
function splice_centers() = [
    [split_x, -rim + wall + flange / 2, "x"],
    [split_x, field_h + rim - wall - flange / 2, "x"],
    [-rim + wall + flange / 2, split_y, "y"],
    [field_w + rim - wall - flange / 2, split_y, "y"],
];
function splice_points() = [
    for (c = splice_centers(), s = [-1, 1])
        c[2] == "x" ? [c[0] + s * splice_hole, c[1]] : [c[0], c[1] + s * splice_hole]
];

module splice() {
    w = flange - 2;
    difference() {
        translate([-splice_l / 2, -w / 2, 0]) cube([splice_l, w, flange_t]);
        for (s = [-1, 1]) translate([s * splice_hole, 0, -E]) cylinder(d = screw_d, h = flange_t + 2 * E);
    }
}

// Viertel: qx/qy = 0 (links/unten) oder 1 (rechts/oben)
module corner(qx, qy, what = "frame") {
    intersection() {
        if (what == "accent") accent(); else frame_full();
        box(qx == 0 ? -rim - 1 : split_x, qy == 0 ? -rim - 1 : split_y,
            qx == 0 ? split_x : field_w + rim + 1, qy == 0 ? split_y : field_h + rim + 1,
            -1, depth + 1);
    }
}

// Druckfertig: an den Ursprung schieben, Front liegt auf dem Bett
module corner_print(qx, qy, what = "frame") {
    translate([qx == 0 ? rim : -split_x, qy == 0 ? rim : -split_y, 0]) corner(qx, qy, what);
}

module panels() {
    for (c = [0 : cols - 1], r = [0 : rows - 1])
        color("#202020") translate([c * panel_size + 0.3, r * panel_size + 0.3, panel_z])
            cube([panel_size - 0.6, panel_size - 0.6, panel_depth]);
    // Leuchtfläche andeuten
    color("#ff3c78", 0.9) translate([0, 0, panel_z - 0.2]) cube([field_w, field_h, 0.2]);
}

if (part == "front") {
    color("#d8d8d8") frame_full();
    panels();
} else if (part == "assembly") {
    gap = 6; // Explosionsabstand zwischen den Ecken
    for (qx = [0, 1], qy = [0, 1])
        translate([qx * gap, qy * gap, 0]) color(["#3a7bd5", "#5aa0e6", "#2f6bbf", "#4b8fdd"][qx + 2 * qy]) corner(qx, qy);
    panels();
    for (fx = foot_x) color("#888") translate([fx, -rim, 0]) mirror([0, 1, 0]) foot();
    color("#e05050") strut_assembled();
    color("#50a0e0") seams_assembled();
    for (p = splice_centers())
        color("#f0b030") translate([p[0], p[1], depth + 2]) rotate([0, 0, p[2] == "x" ? 0 : 90]) splice();
} else if (part == "section") {
    // Querschnitt durch den unteren Rahmenschenkel, mit Panel
    intersection() {
        union() { frame_full(); panels(); }
        box(100, -rim - 1, 130, 60, panel_z - 1, depth + 1);
    }
} else if (part == "accent") {
    accent();
} else if (part == "full") {
    frame_full();
} else if (part == "corner_bl") {
    corner_print(0, 0);
} else if (part == "accent_bl") {
    corner_print(0, 0, "accent");
} else if (part == "corner_br") {
    corner_print(1, 0);
} else if (part == "accent_br") {
    corner_print(1, 0, "accent");
} else if (part == "corner_tl") {
    corner_print(0, 1);
} else if (part == "accent_tl") {
    corner_print(0, 1, "accent");
} else if (part == "corner_tr") {
    corner_print(1, 1);
} else if (part == "accent_tr") {
    corner_print(1, 1, "accent");
} else if (part == "foot") {
    translate([0, 0, foot_h]) rotate([-90, 0, 0]) foot();
} else if (part == "splice") {
    splice();
}
