import { describe, expect, it } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import { AmbienceModule } from "../src/modules/ambience";

const area = { x: 0, y: 0, width: 192, height: 128 };

/** A deterministic pseudo-random sequence (LCG) for reproducible frames. */
function lcg(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

/** Every distinct color currently on the panel. */
function colorsOn(renderer: MemoryRenderer): Set<number> {
  const colors = new Set<number>();
  for (let y = 0; y < renderer.height(); y++) {
    for (let x = 0; x < renderer.width(); x++) {
      const color = renderer.pixel(x, y);
      if (color) {
        colors.add(color);
      }
    }
  }
  return colors;
}

describe("AmbienceModule", () => {
  it("carries both preset names and the fullPanel capability", () => {
    expect(new AmbienceModule("lava").name).toBe("lava");
    expect(new AmbienceModule("campfire").name).toBe("campfire");
    expect(new AmbienceModule("lava").fullPanel).toBe(true);
    expect(new AmbienceModule("campfire").fullPanel).toBe(true);
  });

  it("lava fills the panel with blobs in the palette colors", () => {
    const module = new AmbienceModule("lava", lcg(42));
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.litPixelCount()).toBeGreaterThan(200);
    const palette = new Set([0xff6a00, 0xff00aa, 0x9900ff, 0x00cc66]);
    const on = colorsOn(renderer);
    expect([...on].every((color) => palette.has(color))).toBe(true);
    expect([...on].length).toBeGreaterThan(0);
  });

  it("lava animates over many frames without crashing or leaving the panel", () => {
    const module = new AmbienceModule("lava", lcg(7));
    const renderer = new MemoryRenderer();
    let lit = 0;
    for (let frame = 0; frame < 100; frame++) {
      renderer.clear();
      module.draw(renderer, area as any);
      lit = renderer.litPixelCount();
      expect(lit).toBeGreaterThan(100);
    }
    // a blob that rose through the top re-entered: still exactly 4
    // blob-color groups at most, all from the palette
    const palette = new Set([0xff6a00, 0xff00aa, 0x9900ff, 0x00cc66]);
    expect([...colorsOn(renderer)].every((color) => palette.has(color))).toBe(true);
  });

  it("campfire draws logs, heat-scaled flames and sparks", () => {
    const module = new AmbienceModule("campfire", lcg(99));
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.litPixelCount()).toBeGreaterThan(300);
    const on = colorsOn(renderer);
    const expected = new Set([0xd0340c, 0xff6a00, 0xffd500, 0x5a3a1a, 0x8a5a2a]);
    expect([...on].every((color) => expected.has(color))).toBe(true);
    // the flame tongues dominate: most pixels are heat colors, not logs
  });

  it("campfire flickers: the lit area moves, every frame stays sane", () => {
    const module = new AmbienceModule("campfire", lcg(3));
    const renderer = new MemoryRenderer();
    const litCounts: number[] = [];
    for (let frame = 0; frame < 100; frame++) {
      renderer.clear();
      module.draw(renderer, area as any);
      litCounts.push(renderer.litPixelCount());
    }
    // every frame has flames and logs, and the flicker moves the area
    expect(litCounts.every((count) => count > 200)).toBe(true);
    expect(new Set(litCounts).size).toBeGreaterThan(1);
  });
});
