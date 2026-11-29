import { describe, expect, it } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import { DrawModule } from "../src/modules/draw";

const font = { stringWidth: (t: string) => t.length * 5, height: () => 8 };

describe("DrawModule", () => {
  it("accepts draw points and renders them at absolute coordinates", async () => {
    const module = new DrawModule(font);
    module.onMessage({ type: "draw", data: { x: 10.4, y: 20.6 } });
    module.onMessage({ type: "draw", data: { x: 30, y: 40 } });
    await module.start();

    const renderer = new MemoryRenderer();
    module.draw(renderer, { x: 3, y: 27, width: 186, height: 82 });
    // circle radius 1 around (10, 21) is red
    expect(renderer.pixel(11, 21)).toBe(0xff0000);
    expect(renderer.pixel(30, 41)).toBe(0xff0000);
    // coords of the last point in the footer zone
    expect(renderer.textOps.some((op) => op.text === "x: 30")).toBe(true);
    expect(renderer.textOps.some((op) => op.text === "y: 40")).toBe(true);
  });

  it("drops invalid and out-of-bounds points instead of passing them on", () => {
    const module = new DrawModule(font);
    module.onMessage({ type: "draw", data: { x: "abc", y: 5 } });
    module.onMessage({ type: "draw", data: {} });
    module.onMessage({ type: "draw", data: null });
    module.onMessage(null);
    const renderer = new MemoryRenderer();
    module.draw(renderer, { x: 3, y: 27, width: 186, height: 82 });
    expect(renderer.litPixelCount()).toBe(0);

    // out-of-bounds points are stored but skipped at draw time
    module.onMessage({ type: "draw", data: { x: 500, y: 40 } });
    const renderer2 = new MemoryRenderer();
    module.draw(renderer2, { x: 3, y: 27, width: 186, height: 82 });
    expect(renderer2.litPixelCount()).toBe(0);
  });

  it("rejects unknown message types instead of treating them as points", () => {
    const module = new DrawModule(font);
    module.onMessage({ type: "mystery", data: { x: 10, y: 10 } });
    const renderer = new MemoryRenderer();
    module.draw(renderer, { x: 3, y: 27, width: 186, height: 82 });
    expect(renderer.litPixelCount()).toBe(0);
  });

  it("a text message replaces the drawing; drawing clears the text", () => {
    const module = new DrawModule(font);
    module.onMessage({ type: "draw", data: { x: 10, y: 10 } });
    module.onMessage({ type: "message", data: "Hello Klaus" });

    const renderer = new MemoryRenderer();
    module.draw(renderer, { x: 3, y: 27, width: 186, height: 82 });
    expect(renderer.textOps.map((op) => op.text)).toContain("Hello Klaus");
    // the point was cleared with the text switch
    expect(renderer.pixel(10, 11)).toBe(0);

    module.onMessage({ type: "draw", data: { x: 10, y: 10 } });
    const renderer2 = new MemoryRenderer();
    module.draw(renderer2, { x: 3, y: 27, width: 186, height: 82 });
    expect(renderer2.textOps.map((op) => op.text).join(" ")).not.toContain("Hello");
    expect(renderer2.pixel(11, 10)).toBe(0xff0000);
  });
});
