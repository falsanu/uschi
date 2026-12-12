import { describe, expect, it } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import { AmbienceModule, firePalette, lavaPalette } from "../src/modules/ambience";
import { LavaField } from "../src/modules/lavaField";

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

/** The lava lamp's ramp: glass, glow, wax shades. */
const LAVA_SHADES = new Set(lavaPalette());
/** Wax: anything with real red in it (the glass and glow stay dark). */
const isWax = (color: number) => color >> 16 > 150;

describe("AmbienceModule", () => {
  it("carries both preset names and the fullPanel capability", () => {
    expect(new AmbienceModule("lava").name).toBe("lava");
    expect(new AmbienceModule("campfire").name).toBe("campfire");
    expect(new AmbienceModule("lava").fullPanel).toBe(true);
    expect(new AmbienceModule("campfire").fullPanel).toBe(true);
  });

  it("firePalette ramps black over red and orange to a bright tip", () => {
    const palette = firePalette();
    expect(palette).toHaveLength(256);
    expect(palette[0]).toBe(0x000000);
    expect(palette[30]).toBeGreaterThan(0);
    expect(palette[255]).toBeGreaterThan(0xf0f0f0 >> 0);
  });

  it("lavaPalette ramps from dark glass to an amber core, never white", () => {
    const palette = lavaPalette();
    expect(palette[0] >> 16).toBeLessThan(40);
    const core = palette[palette.length - 1];
    expect(core >> 16).toBe(255);
    expect(core & 0xff).toBeLessThan(80); // amber, not white
  });

  it("the lava field keeps its wax in balance over a long run", () => {
    const field = new LavaField(192, 128, lcg(1), 3);
    let min = 1;
    let max = 0;
    for (let step = 0; step < 6000; step++) {
      field.step();
      min = Math.min(min, field.waxShare());
      max = Math.max(max, field.waxShare());
    }
    // never dies out, never floods the lamp
    expect(min).toBeGreaterThan(0.1);
    expect(max).toBeLessThan(0.9);
  });

  it("lava fills the panel with wax over dim glass, nothing else", () => {
    const module = new AmbienceModule("lava", lcg(42));
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.litPixelCount()).toBe(192 * 128); // the glass covers all
    const on = colorsOn(renderer);
    expect([...on].every((color) => LAVA_SHADES.has(color))).toBe(true);
    // wax and not just glass: some pixels above the threshold
    expect([...on].some(isWax)).toBe(true);
  });

  it("lava animates over many frames without crashing", () => {
    const module = new AmbienceModule("lava", lcg(7));
    const renderer = new MemoryRenderer();
    for (let frame = 0; frame < 100; frame++) {
      renderer.clear();
      module.draw(renderer, area as any);
      expect(renderer.litPixelCount()).toBe(192 * 128);
      expect([...colorsOn(renderer)].every((color) => LAVA_SHADES.has(color))).toBe(true);
    }
  });

  it("campfire maps every cell through the fire palette", () => {
    const module = new AmbienceModule("campfire", lcg(99));
    const renderer = new MemoryRenderer();
    // the heat needs a few frames to rise: after the warmup the fire
    // column is fully developed
    for (let frame = 0; frame < 30; frame++) {
      renderer.clear();
      module.draw(renderer, area as any);
    }
    const palette = new Set(firePalette());
    palette.add(0); // unlit cells stay black
    const on = colorsOn(renderer);
    expect([...on].every((color) => palette.has(color))).toBe(true);
    // the fire is lit: a good share of the panel carries heat
    expect(renderer.litPixelCount()).toBeGreaterThan(1200);
  });

  it("campfire flickers: the heat map moves, every frame stays sane", () => {
    const module = new AmbienceModule("campfire", lcg(3));
    const renderer = new MemoryRenderer();
    const litCounts: number[] = [];
    for (let frame = 0; frame < 100; frame++) {
      renderer.clear();
      module.draw(renderer, area as any);
      litCounts.push(renderer.litPixelCount());
    }
    expect(litCounts.every((count) => count > 400)).toBe(true);
    expect(new Set(litCounts).size).toBeGreaterThan(1);
  });
});
