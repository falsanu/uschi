import { describe, expect, it } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import { DrawModule } from "../src/modules/draw";

// the three fonts of the draw registration: 5x8 (wide 5px glyphs here),
// 6x12 and 8x16 keep their metrics distinguishable in tests
const fonts = {
  "5x8": { stringWidth: (t: string) => t.length * 5, height: () => 8 },
  "6x12": { stringWidth: (t: string) => t.length * 6, height: () => 12 },
  "8x16": { stringWidth: (t: string) => t.length * 8, height: () => 16 },
};
const font = fonts["5x8"]; // the default text font

describe("DrawModule", () => {
  it("accepts draw points and renders them at absolute coordinates", async () => {
    const module = new DrawModule(fonts);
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
    const module = new DrawModule(fonts);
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
    const module = new DrawModule(fonts);
    module.onMessage({ type: "mystery", data: { x: 10, y: 10 } });
    const renderer = new MemoryRenderer();
    module.draw(renderer, { x: 3, y: 27, width: 186, height: 82 });
    expect(renderer.litPixelCount()).toBe(0);
  });

  it("text and drawing coexist: neither wipes the other", () => {
    const module = new DrawModule(fonts);
    module.onMessage({ type: "draw", data: { x: 10, y: 10 } });
    module.onMessage({ type: "message", data: "Hello Klaus" });

    let renderer = new MemoryRenderer(192, 128);
    module.draw(renderer, { x: 3, y: 27, width: 186, height: 82 });
    // both are rendered: the stroke AND the text
    expect(renderer.textOps.map((op) => op.text)).toContain("Hello Klaus");
    expect(renderer.pixel(11, 10)).toBe(0xff0000);

    // drawing after typing keeps the text
    module.onMessage({ type: "draw", data: { x: 50, y: 60 } });
    renderer = new MemoryRenderer(192, 128);
    module.draw(renderer, { x: 3, y: 27, width: 186, height: 82 });
    expect(renderer.textOps.map((op) => op.text)).toContain("Hello Klaus");
    expect(renderer.pixel(51, 60)).toBe(0xff0000);
  });

  it("renders text left (default), centered and right aligned", () => {
    const module = new DrawModule(fonts);
    const renderer = new MemoryRenderer(192, 128);
    const text = "abc"; // 3 * 5px = 15px wide in the 5x8 font

    module.onMessage({ type: "message", data: text });
    module.draw(renderer, { x: 3, y: 27, width: 186, height: 82 });
    expect(renderer.textOps[0].x).toBe(10); // left: margin

    module.onMessage({ type: "message", data: text, align: "center" });
    const centered = new MemoryRenderer(192, 128);
    module.draw(centered, { x: 3, y: 27, width: 186, height: 82 });
    expect(centered.textOps[0].x).toBe(Math.floor((192 - 15) / 2));

    module.onMessage({ type: "message", data: text, align: "right" });
    const right = new MemoryRenderer(192, 128);
    module.draw(right, { x: 3, y: 27, width: 186, height: 82 });
    expect(right.textOps[0].x).toBe(192 - 10 - 15);
  });

  it("renders text in the chosen font size and color", () => {
    const module = new DrawModule(fonts);
    const renderer = new MemoryRenderer(192, 128);
    // draw restores the old fg color; capture the color at draw time
    const drawnColors: number[] = [];
    const origText = renderer.drawText.bind(renderer);
    renderer.drawText = (text: string, x: number, y: number) => {
      drawnColors.push(renderer.readFgColor());
      return origText(text, x, y);
    };
    module.onMessage({
      type: "message",
      data: "Hi",
      font: "8x16",
      color: "#ff8800",
    });
    module.draw(renderer, { x: 3, y: 27, width: 186, height: 82 });

    expect(renderer.currentFontOrNull()).toBe(fonts["8x16"]);
    expect(drawnColors[0]).toBe(0xff8800);
    // the 8x16 block (1 line in a 128px panel) is vertically centered
    expect(renderer.textOps[0].y).toBe(Math.floor((128 - 17) / 2));
  });

  it("keeps the last style for unknown or missing style values", () => {
    const module = new DrawModule(fonts);
    const renderer = new MemoryRenderer(192, 128);
    const drawnColors: number[] = [];
    const origText = renderer.drawText.bind(renderer);
    renderer.drawText = (text: string, x: number, y: number) => {
      drawnColors.push(renderer.readFgColor());
      return origText(text, x, y);
    };
    module.onMessage({ type: "message", data: "stay", font: "6x12", align: "right", color: "00ff00" });
    module.onMessage({ type: "message", data: "styled", font: "bogus", align: 5, color: "nope" });
    module.draw(renderer, { x: 3, y: 27, width: 186, height: 82 });

    expect(renderer.currentFontOrNull()).toBe(fonts["6x12"]);
    expect(drawnColors[0]).toBe(0x00ff00);
    const text = "styled"; // 6 * 6px = 36px
    expect(renderer.textOps[0].x).toBe(192 - 10 - 36); // still right aligned
  });

  it("draws each point in its pen color; missing or invalid colors keep the last", () => {
    const module = new DrawModule(fonts);
    module.onMessage({ type: "draw", data: { x: 10, y: 10 }, color: "#00ff00" });
    module.onMessage({ type: "draw", data: { x: 30, y: 40 } }); // no color
    module.onMessage({ type: "draw", data: { x: 50, y: 60 }, color: "bogus" }); // invalid color
    const renderer = new MemoryRenderer(192, 128);
    module.draw(renderer, { x: 3, y: 27, width: 186, height: 82 });
    expect(renderer.pixel(11, 10)).toBe(0x00ff00);
    expect(renderer.pixel(31, 40)).toBe(0x00ff00);
    expect(renderer.pixel(51, 60)).toBe(0x00ff00);
  });

  it("clear targets: drawing-clear keeps text, text-clear keeps points, bare clear wipes all", () => {
    const module = new DrawModule(fonts);
    const drawArea = { x: 3, y: 27, width: 186, height: 82 };

    // clear drawing while only text exists: the text stays
    module.onMessage({ type: "message", data: "Hello" });
    module.onMessage({ type: "clear", data: "drawing" });
    let renderer = new MemoryRenderer(192, 128);
    module.draw(renderer, drawArea);
    expect(renderer.textOps.map((op) => op.text)).toContain("Hello");

    // clear text: the panel goes empty
    module.onMessage({ type: "clear", data: "text" });
    renderer = new MemoryRenderer(192, 128);
    module.draw(renderer, drawArea);
    expect(renderer.textOps.length).toBe(0);
    expect(renderer.litPixelCount()).toBe(0);

    // points survive a text clear
    module.onMessage({ type: "draw", data: { x: 10, y: 10 } });
    module.onMessage({ type: "clear", data: "text" });
    renderer = new MemoryRenderer(192, 128);
    module.draw(renderer, drawArea);
    expect(renderer.pixel(11, 10)).toBe(0xff0000);

    // clear drawing: the points are gone
    module.onMessage({ type: "clear", data: "drawing" });
    renderer = new MemoryRenderer(192, 128);
    module.draw(renderer, drawArea);
    expect(renderer.pixel(11, 10)).toBe(0);

    // clear without a target wipes whatever is there
    module.onMessage({ type: "message", data: "Bye" });
    module.onMessage({ type: "clear" });
    renderer = new MemoryRenderer(192, 128);
    module.draw(renderer, drawArea);
    expect(renderer.textOps.length).toBe(0);
    expect(renderer.litPixelCount()).toBe(0);
  });
});
