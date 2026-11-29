import { describe, expect, it } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import { SchoolModule, LessonPlan } from "../src/modules/school";

const fonts = {
  titleFont: { stringWidth: (t: string) => t.length * 8, height: () => 16 },
  smallFont: { stringWidth: (t: string) => t.length * 4, height: () => 6 },
};

const kids: LessonPlan[] = [
  {
    name: "Helena",
    plan: [
      ["De", "Mu", "Et", "Ma", "De"],
      ["Sp", "Ph", "Ma", "Fr", "Ge"],
    ],
  },
  {
    name: "Mathilda",
    plan: [
      ["Sa", "De", "De", "Ma", "Ku"],
      ["Sp", "Ma", "Mu", "Med", "Ma"],
    ],
  },
];

describe("SchoolModule", () => {
  it("draws the first kid's name and subjects into the area", async () => {
    const r = new MemoryRenderer(192, 128);
    const m = new SchoolModule(kids, fonts);
    await m.start();
    m.draw(r, { x: 3, y: 27, width: 186, height: 82 });

    const texts = r.textOps.map((t) => t.text);
    expect(texts).toContain("Helena");
    for (const subject of ["De", "Mu", "Et", "Ma"]) {
      expect(texts).toContain(subject);
    }
    // boxes drawn (grid ring)
    expect(r.litPixelCount()).toBeGreaterThan(50);
    // everything within the area
    for (const t of r.textOps) {
      expect(t.x).toBeGreaterThanOrEqual(3);
      expect(t.y).toBeLessThan(27 + 82);
    }
  });

  it("alternates kids every 15 draws", async () => {
    const r = new MemoryRenderer(192, 128);
    const m = new SchoolModule(kids, fonts, 15);
    await m.start();
    for (let i = 0; i < 15; i++) {
      m.draw(r, { x: 3, y: 27, width: 186, height: 82 });
    }
    expect(r.textOps.some((t) => t.text === "Mathilda")).toBe(false);
    m.draw(r, { x: 3, y: 27, width: 186, height: 82 }); // draw 16
    expect(r.textOps.some((t) => t.text === "Mathilda")).toBe(true);
  });

  it("throws without kids", () => {
    expect(() => new SchoolModule([], fonts)).toThrow();
  });
});
