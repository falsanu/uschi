import { describe, expect, it } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import {
  WatchfacesModule,
  normalizeWatchface,
  DEFAULT_WATCHFACE,
  type TimeSource,
} from "../src/modules/watchfaces";

// the 10x20 font: 10 px per glyph column, 20 px tall
const font = { stringWidth: (text: string) => text.length * 10, height: () => 20 };

// the content area of a 64 px panel with the watchfaces CONTENT_PADDING
// exception ({ top: 1, bottom: 0 }, like pixelgifs): header 24 + 1, footer 10
const area = { x: 3, y: 25, width: 58, height: 29 };

/** A TimeSource frozen at one local time. */
function at(hour: number, minute: number, second = 0): TimeSource {
  return { now: () => new Date(2026, 11, 1, hour, minute, second) };
}

function renderer(): MemoryRenderer {
  return new MemoryRenderer(64, 64);
}

describe("normalizeWatchface", () => {
  it("accepts the three faces case-insensitively and trimmed", () => {
    expect(normalizeWatchface("digital")).toBe("digital");
    expect(normalizeWatchface("Analog ")).toBe("analog");
    expect(normalizeWatchface("BINARY")).toBe("binary");
  });

  it("falls back to digital for anything unknown or missing", () => {
    expect(normalizeWatchface("sundial")).toBe(DEFAULT_WATCHFACE);
    expect(normalizeWatchface("")).toBe(DEFAULT_WATCHFACE);
    expect(normalizeWatchface(undefined)).toBe(DEFAULT_WATCHFACE);
  });

  it("the module normalizes its constructor face the same way", () => {
    expect(new WatchfacesModule("quartz", font).face).toBe("digital");
    expect(new WatchfacesModule("analog", font).face).toBe("analog");
  });

  it("a face provider is re-read per frame: switches without a respawn", () => {
    let face = "digital";
    const module = new WatchfacesModule(() => face, font, { time: at(13, 5) });
    const r = renderer();
    module.draw(r, area);
    expect(r.textOps[0]?.text).toBe("13:05");
    face = "analog";
    const after = renderer(); // clear() does not wipe textOps: a fresh surface
    module.draw(after, area);
    expect(after.textOps.length).toBe(0); // the analog face draws pixels, no text
    expect(after.pixel(32, 39)).toBe(0xffffff); // white hub of the analog dial
  });
});

describe("digital face", () => {
  it("draws HH:MM centered in the content area", () => {
    const module = new WatchfacesModule("digital", font, { time: at(13, 5) });
    const r = renderer();
    module.draw(r, area);
    // 5 glyphs = 50 px wide in a 58 px area, 20 px tall in 29 px
    expect(r.textOps).toEqual([{ text: "13:05", x: 3 + 4, y: 25 + 4 }]);
  });

  it("pads single digits, also across midnight", () => {
    const module = new WatchfacesModule("digital", font, { time: at(0, 7) });
    const r = renderer();
    module.draw(r, area);
    expect(r.textOps[0]?.text).toBe("00:07");
  });
});

describe("analog face", () => {
  it("draws dial, ticks and hands for 15:00:00", () => {
    // center (32, 39), radius 13 in the 58x29 content area
    const module = new WatchfacesModule("analog", font, { time: at(15, 0, 0) });
    const r = renderer();
    module.draw(r, area);
    // dial: a circle pixel between the hour ticks, in the uschi blue
    expect(r.pixel(40, 29)).toBe(0x075078);
    // 12 o'clock tick: white, beyond the second hand's reach
    expect(r.pixel(32, 39 - 13)).toBe(0xffffff);
    // hour hand: 3 o'clock direction, half the radius, white
    expect(r.pixel(32 + 7, 39)).toBe(0xffffff);
    // second hand: 12 o'clock, red, over the tick pixel it crosses
    expect(r.pixel(32, 39 - 12)).toBe(0xff0000);
    // center pixel: white hub over all hands
    expect(r.pixel(32, 39)).toBe(0xffffff);
  });

  it("moves the minute hand with the time", () => {
    // 15:42 -> minute hand at 252 degrees, between the 7 and 8 o'clock ticks
    const module = new WatchfacesModule("analog", font, { time: at(15, 42, 0) });
    const r = renderer();
    module.draw(r, area);
    expect(r.pixel(22, 42)).toBe(0xffffff);
  });
});

describe("binary face", () => {
  it("draws 12:34:56 as lit and unlit bit cells in group colors", () => {
    // grid: 6 columns of 6 px outlined cells (gap 3), 4 rows (gap 1), origin (6, 26)
    const module = new WatchfacesModule("binary", font, { time: at(12, 34, 56) });
    const r = renderer();
    module.draw(r, area);
    const cell = (column: number, row: number) => r.pixel(6 + column * 9, 26 + row * 7);
    // 12 -> hour tens 1 (bit 1, bottom row), hour ones 2 (bit 2, third row)
    expect(cell(0, 3)).toBe(0xff0000);
    expect(cell(1, 2)).toBe(0xff0000);
    // 34 -> minute tens 3 (bits 2+1), minute ones 4 (bit 4)
    expect(cell(2, 2)).toBe(0x00ff00);
    expect(cell(2, 3)).toBe(0x00ff00);
    expect(cell(3, 1)).toBe(0x00ff00);
    // 56 -> second tens 5 (bits 4+1), second ones 6 (bits 4+2)
    expect(cell(4, 1)).toBe(0x0000ff);
    expect(cell(4, 3)).toBe(0x0000ff);
    expect(cell(5, 1)).toBe(0x0000ff);
    expect(cell(5, 2)).toBe(0x0000ff);
    // unlit cells stay visible as dim gray placeholders
    expect(cell(0, 0)).toBe(0x202020);
    expect(cell(1, 0)).toBe(0x202020);
  });

  it("switches the second columns when the injected time advances", () => {
    let now = new Date(2026, 11, 1, 10, 0, 0);
    const module = new WatchfacesModule("binary", font, { time: { now: () => now } });
    const r = renderer();
    module.draw(r, area);
    expect(r.pixel(6 + 5 * 9, 26 + 3 * 7)).toBe(0x202020); // second ones 0: bit 1 off
    now = new Date(2026, 11, 1, 10, 0, 1);
    module.draw(r, area);
    expect(r.pixel(6 + 5 * 9, 26 + 3 * 7)).toBe(0x0000ff); // second ones 1: bit 1 on
  });
});
