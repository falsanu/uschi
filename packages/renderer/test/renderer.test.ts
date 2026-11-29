import { describe, expect, it } from "vitest";
import { MemoryRenderer, ManualClock } from "../src/memory";

describe("MemoryRenderer", () => {
  it("starts empty and clear() wipes lit pixels", () => {
    const r = new MemoryRenderer(8, 4);
    expect(r.litPixelCount()).toBe(0);
    r.fgColor(0xffffff).setPixel(0, 0);
    expect(r.litPixelCount()).toBe(1);
    r.clear();
    expect(r.litPixelCount()).toBe(0);
  });

  it("setPixel uses the current fg color", () => {
    const r = new MemoryRenderer(4, 4);
    r.fgColor(0x123456).setPixel(1, 2);
    expect(r.pixel(1, 2)).toBe(0x123456);
  });

  it("drawLine lights both endpoints and the middle", () => {
    const r = new MemoryRenderer(9, 3);
    r.drawLine(0, 1, 8, 1);
    expect(r.pixel(0, 1)).not.toBe(0);
    expect(r.pixel(4, 1)).not.toBe(0);
    expect(r.pixel(8, 1)).not.toBe(0);
  });

  it("drawRect outlines without filling", () => {
    const r = new MemoryRenderer(10, 10);
    r.drawRect(2, 2, 4, 3);
    expect(r.pixel(2, 2)).not.toBe(0); // corner
    expect(r.pixel(5, 4)).not.toBe(0); // opposite corner
    expect(r.pixel(3, 3)).toBe(0); // inside stays empty
  });

  it("drawCircle lights the ring, not the middle", () => {
    const r = new MemoryRenderer(16, 16);
    r.drawCircle(8, 8, 4);
    expect(r.pixel(8, 4)).not.toBe(0); // top of ring
    expect(r.pixel(8, 8)).toBe(0); // center untouched
  });

  it("records text ops and syncs", () => {
    const r = new MemoryRenderer(10, 10);
    r.drawText("Mathilda", 5, 5);
    r.drawText("De", 0, 2);
    r.sync();
    expect(r.textOps).toEqual([
      { text: "Mathilda", x: 5, y: 5 },
      { text: "De", x: 0, y: 2 },
    ]);
    expect(r.syncs()).toBe(1);
  });

  it("ignores out-of-bounds pixels instead of throwing", () => {
    const r = new MemoryRenderer(4, 4);
    expect(() => r.setPixel(-1, 99)).not.toThrow();
  });
});

describe("ManualClock", () => {
  it("runs the frame callback per tick and only while started", () => {
    const clock = new ManualClock();
    let frames = 0;
    clock.start(() => frames++);
    clock.tick();
    clock.tick();
    expect(frames).toBe(2);
    clock.stop();
    expect(() => clock.tick()).toThrow();
  });
});
