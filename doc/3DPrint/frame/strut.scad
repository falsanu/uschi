// Querstrebe hinter der oberen Panelreihe (Issue #72): trägt Pi 5 + Matrix-HAT,
// Netzteil LPV-100 und die zwei Schlüssellöcher für die Wandmontage.
// Zwei Hälften (links/rechts), jede für sich in drei Messingeinsätze geschraubt.
// Teil wählen mit -D 'part="..."': strut_left, strut_right, spacers (4 lang + 2 kurz) (druckfertig), strut (Vorschau)
include <params.scad>

part = "strut";

E = 0.01;
plate_z   = back_z + strut_lift;          // Unterseite der Platte
plate_top = plate_z + strut_t;
y0 = strut_y - 10;                        // Platte von y0 bis y0 + strut_w (oben bis knapp unter die Einsätze der Oberkante)
pad_d = 11;
key_w = 30;                               // Schlüsselloch-Bügel (X)
pi_board = [85, 56];
pi_holes = [[3.5, 3.5], [61.5, 3.5], [3.5, 52.5], [61.5, 52.5]];
pi_origin = [52, y0 + 6];
psu_origin = [244, y0 + 8];
tb_y = y0 + strut_w - tb_size[1] - 8;     // Klemmleisten in der oberen Reihe
tb_x = [70, 300];                         // linke Kante je Klemmleiste (links + rechts)
key_x = [18, 434];                        // linke Kante der Schlüssellochbügel
tie_x = [280, 400];                       // Kabelbinder fürs Netzteil
key_y = y0 + 22;                          // Mitte der Schlüssellöcher

function strut_screws(half) = [
    for (c = [0 : cols - 1], a = [insert_inset, panel_size - insert_inset])
        let (x = c * panel_size + a) if ((half == 0) == (x < field_w / 2)) x
];

module keyhole_bracket(x) {
    translate([x, 0, 0]) difference() {
        union() {
            for (wx = [0, key_w - 4]) translate([wx, key_y - 15, plate_top - E]) cube([4, 30, depth - plate_top + E]);
            translate([0, key_y - 15, depth - 4]) cube([key_w, 30, 4]);
        }
        // Schlüsselloch: Kopf unten rein, nach unten absenken, Schaft rastet oben im Schlitz
        translate([key_w / 2, key_y - 5, depth - 5]) cylinder(d = 9, h = 6);
        hull() for (dy = [-5, 5]) translate([key_w / 2, key_y + dy, depth - 5]) cylinder(d = 4.5, h = 6);
    }
}

module half(h) {
    x0 = h == 0 ? 0 : field_w / 2 + 0.5;
    x1 = h == 0 ? field_w / 2 - 0.5 : field_w;
    difference() {
        union() {
            translate([x0, y0, plate_z]) cube([x1 - x0, strut_w, strut_t]);
            // Klemmleiste: zwei Schraubdome und seitliche Führung
            translate([tb_x[h], tb_y, plate_top - E]) {
                for (x = [(tb_size[0] - tb_pitch) / 2, (tb_size[0] + tb_pitch) / 2]) translate([x, tb_size[1] / 2, 0]) cylinder(d = 8, h = 4 + E);
                for (y = [-3, tb_size[1]]) translate([0, y, 0]) cube([tb_size[0], 3, 6]);
            }
            if (h == 0) {
                // Pi-Abstandshalter
                for (p = pi_holes) translate([pi_origin[0] + p[0], pi_origin[1] + p[1], plate_top - E]) cylinder(d = 6, h = pi_standoff + E);
                keyhole_bracket(key_x[0]);
            } else {
                // Netzteil-Anschläge an den Enden
                for (x = [psu_origin[0] - 3, psu_origin[0] + psu_size[0]]) translate([x, psu_origin[1], plate_top - E]) cube([3, psu_size[1], 10]);
                keyhole_bracket(key_x[1]);
            }
        }
        for (x = strut_screws(h)) translate([x, strut_y, back_z - 1]) {
            cylinder(d = insert_hole_d, h = 50);
            translate([0, 0, plate_top - back_z + 1 - 3]) cylinder(d = 6.5, h = 10); // Kopfsenkung
        }
        for (x = [(tb_size[0] - tb_pitch) / 2, (tb_size[0] + tb_pitch) / 2]) translate([tb_x[h] + x, tb_y + tb_size[1] / 2, plate_top]) cylinder(d = 2.8, h = 10);
        if (h == 0) for (p = pi_holes) translate([pi_origin[0] + p[0], pi_origin[1] + p[1], plate_top]) cylinder(d = 2.2, h = pi_standoff + 1);
        if (h == 1) for (x = tie_x, y = [psu_origin[1] - 4, psu_origin[1] + psu_size[1] + 4])
            translate([x - 4, y - 2, plate_z - 1]) cube([8, 4, strut_t + 2]);
        // Lüftung unter dem Pi
        if (h == 0) for (i = [0 : 4]) translate([pi_origin[0] + 12 + i * 13, pi_origin[1] + 10, plate_z - 1]) cube([5, pi_board[1] - 20, strut_t + 2]);
    }
}

// Abstandshülse zwischen Panel und Strebe (separat gedruckt, damit die Platte flach druckbar ist).
// Ganz außen liegt die Halteleiste des Rahmens darunter, dort ist die Hülse kürzer.
module spacer(outer = false) {
    difference() {
        cylinder(d = pad_d, h = strut_lift - (outer ? ledge : 0));
        translate([0, 0, -1]) cylinder(d = insert_hole_d, h = strut_lift + 2);
    }
}

module strut_assembled() {
    half(0); half(1);
    for (x = concat(strut_screws(0), strut_screws(1))) {
        outer = x < ledge_in || x > field_w - ledge_in;
        translate([x, strut_y, back_z + (outer ? ledge : 0)]) spacer(outer);
    }
}

// Platzhalter für Pi und Netzteil in der Vorschau
module strut_parts() {
    color("#2e8b57") translate([pi_origin[0], pi_origin[1], plate_top + pi_standoff]) cube([pi_board[0], pi_board[1], pi_stack_h]);
    color("#c0c0c0") translate([psu_origin[0], psu_origin[1], plate_top]) cube(psu_size);
    for (x = tb_x) color("#303040") translate([x, tb_y, plate_top + 4]) cube(tb_size);
}

pi_top  = plate_top + pi_standoff + pi_stack_h;
psu_top = plate_top + psu_size[2];
echo(str("Pi-Oberkante z=", pi_top, " mm (Platz für Pi+HAT ab Platine: ", depth - plate_top - pi_standoff, " mm), Netzteil z=", psu_top, " mm, Klemmleiste z=", plate_top + 4 + tb_size[2], " mm, Rahmentiefe ", depth, " mm"));

if (part == "strut") { color("#e05050") strut_assembled(); strut_parts(); }
else if (part == "strut_left")  translate([0, -y0, -plate_z]) half(0);
else if (part == "strut_right") translate([-field_w / 2, -y0, -plate_z]) half(1);
else if (part == "spacers") { for (i = [0 : 3]) translate([i * 15, 0, 0]) spacer(false); for (i = [0 : 1]) translate([i * 15, 15, 0]) spacer(true); }
