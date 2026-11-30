import { describe, expect, it, vi } from "vitest";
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

  it("alternates kids after the configured seconds of wall clock", async () => {
    const r = new MemoryRenderer(192, 128);
    const m = new SchoolModule(kids, fonts, 15);
    await m.start();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      for (let t = 0; t < 15000; t += 1000) {
        vi.setSystemTime(t);
        m.draw(r, { x: 3, y: 27, width: 186, height: 82 });
      }
      expect(r.textOps.some((t) => t.text === "Mathilda")).toBe(false);
      vi.setSystemTime(15000);
      m.draw(r, { x: 3, y: 27, width: 186, height: 82 }); // after 15 s
      expect(r.textOps.some((t) => t.text === "Mathilda")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("throws without kids", () => {
    expect(() => new SchoolModule([], fonts)).toThrow();
  });
});
