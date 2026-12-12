// Bilder für die Druck- und Zusammenbauanleitung (manual/index.html).
// Je Schritt: neue Teile in Uschi-Blau, schon verbaute grau. -D 'step="..."'
include <../frame.scad>
include <../strut.scad>
use <../seams.scad>
part = "none";
step = "parts";

NEW = "#36A9E8"; OLD = "#5c5f66"; PANEL = "#26282c"; LIME = "#D3FC03";

module panels_back() for (c = [0 : cols - 1], r = [0 : rows - 1])
    color(PANEL) translate([c * panel_size + 0.3, r * panel_size + 0.3, panel_z]) cube([panel_size - 0.6, panel_size - 0.6, panel_depth]);
module inserts() for (c = [0 : cols - 1], r = [0 : rows - 1], a = insert_along, p = [
        [insert_inset, a], [panel_size - insert_inset, a], [a, insert_inset], [a, panel_size - insert_inset]])
    color("#c9a24a") translate([c * panel_size + p[0], r * panel_size + p[1], back_z]) cylinder(d = 5, h = 0.6);
module frame_parts(c, gap = 0, lime = false) for (qx = [0, 1], qy = [0, 1])
    translate([qx * gap, qy * gap, 0]) { color(c) corner(qx, qy); if (lime) color(LIME) translate([0, 0, -0.05]) corner(qx, qy, "accent"); }
module splices(c) for (p = splice_centers())
    color(c) translate([p[0], p[1], depth + (c == NEW ? 12 : 0)]) rotate([0, 0, p[2] == "x" ? 0 : 90]) splice();
module feet(c) for (fx = foot_x) color(c) translate([fx, -rim, 0]) mirror([0, 1, 0]) foot();

if (step == "parts") {
    // Alle Druckteile in Druckrichtung
    color(OLD) corner_print(0, 0); color(LIME) translate([0, 0, 0.05]) corner_print(0, 0, "accent");
    translate([290, 0, 0]) color(NEW) translate([0, -y0, -plate_z]) half(0);
    translate([290, 130, 0]) color(NEW) translate([-field_w / 2, -y0, -plate_z]) half(1);
    for (i = [0 : 1]) translate([40 + i * 95, 230, knot_h]) mirror([0, 0, 1]) color(NEW) knot();
    for (i = [0 : 5]) translate([300 + i * 40, 270, knot_h]) mirror([0, 0, 1]) color(NEW) tab();
    for (i = [0 : 3]) translate([300 + i * 60, 310, 0]) color(NEW) splice();
    for (i = [0 : 1]) translate([560 + i * 45, 0, 0]) color(NEW) translate([0, 0, foot_h]) rotate([-90, 0, 0]) foot();
    for (i = [0 : 5]) translate([570 + i * 15, 170, 0]) color(NEW) spacer(i < 4 ? knot_h : ledge);
} else if (step == "seams") {
    panels_back(); inserts(); color(NEW) seams_assembled();
} else if (step == "frame") {
    frame_parts(OLD, 14); splices(NEW);
} else if (step == "mount") {
    frame_parts(OLD); splices(OLD); panels_back(); color(OLD) seams_assembled();
    color(NEW) for (c = [0 : cols - 1], r = [0 : rows - 1], a = insert_along, p = [
        [insert_inset, a], [panel_size - insert_inset, a], [a, insert_inset], [a, panel_size - insert_inset]])
        let (x = c * panel_size + p[0], y = r * panel_size + p[1])
        if (x < 20 || x > field_w - 20 || y < 20 || y > field_h - 20)
            translate([x, y, back_z + ledge]) cylinder(d = 5.5, h = 3);
} else if (step == "strut") {
    frame_parts(OLD); splices(OLD); panels_back(); color(OLD) seams_assembled();
    color(NEW) strut_assembled();
} else if (step == "electronics") {
    frame_parts(OLD); splices(OLD); panels_back(); color(OLD) seams_assembled();
    color(OLD) strut_assembled();
    color(NEW) translate([pi_origin[0], pi_origin[1], plate_top + pi_standoff]) cube([pi_board[0], pi_board[1], pi_stack_h]);
    color("#e8e8e8") translate([psu_origin[0], psu_origin[1], plate_top]) cube(psu_size);
    for (x = tb_x) color("#ff8a3d") translate([x, tb_y, plate_top + 4]) cube(tb_size);
} else if (step == "feet") {
    rotate([90, 0, 0]) {
        frame_parts("#2a2c30", 0, true); panels_back(); feet(NEW);
        color("#0a0a0a") translate([0, 0, -0.3]) cube([field_w, field_h, 0.3]);
    }
}
