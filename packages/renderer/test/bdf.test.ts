import { describe, expect, it } from "vitest";
import * as path from "path";
import { BdfMetrics, parseBdf } from "../src/bdf";

function fontPath(name: string): string {
  return path.resolve(import.meta.dirname, "../../../packages/shared/assets/fonts", name);
}

// explicit codepoints so the test source cannot drift into NFD
const AE = "\u00c4"; // Ä
const OE = "\u00d6"; // Ö
const UE = "\u00dc"; // Ü
const SZ = "\u00df"; // ß
const ae = "\u00e4"; // ä
const oe = "\u00f6"; // ö
const ue = "\u00fc"; // ü

const UMLAUTS: Array<[number, string]> = [
  [0xc4, AE],
  [0xd6, OE],
  [0xdc, UE],
  [0xdf, SZ],
  [0xe4, ae],
  [0xf6, oe],
  [0xfc, ue],
];

/** The four fonts the display registry loads. */
const MODULE_FONTS = ["spleen-8x16.bdf", "5x8.bdf", "4x6.bdf", "spleen-6x12.bdf"];

describe("BdfMetrics", () => {
  it("measures umlauts as one glyph with its real width, not as UTF-8 bytes", () => {
    const font = new BdfMetrics("5x8", fontPath("5x8.bdf"));
    // regression: the native stringWidth measured "ä" as Ã+¤ = 10px
    expect(font.stringWidth(ae)).toBe(5);
    // five characters, each one glyph wide (the native measured "Ä" as
    // its two UTF-8 bytes, and "ä" as 10px)
    expect(font.stringWidth(`${AE}pfel`)).toBe(25);
    expect(font.stringWidth("Aepfel")).toBe(30);
    expect(font.stringWidth("Hallo")).toBe(25);
    expect(font.height()).toBe(8);
  });

  it("measures decomposed (NFD) umlauts like composed (NFC) ones", () => {
    const font = new BdfMetrics("5x8", fontPath("5x8.bdf"));
    expect(font.stringWidth("A\u0308")).toBe(font.stringWidth(AE));
    expect(font.stringWidth(`${AE}pfel`)).toBe(font.stringWidth(`A\u0308pfel`));
  });

  it("iterates by codepoint, not by UTF-16 units or bytes", () => {
    const font = new BdfMetrics("5x8", fontPath("5x8.bdf"));
    // 4 characters, 6 bytes, 4 codepoints - width must be 4 * 5
    expect(font.stringWidth(`${AE}${oe}${ue}${SZ}`)).toBe(20);
  });

  it("counts glyphs the font does not have as zero width", () => {
    const font = new BdfMetrics("5x8", fontPath("5x8.bdf"));
    // U+201E („) is not in 5x8.bdf; it must not throw and not add width
    expect(font.stringWidth("x\u201Ey")).toBe(font.hasVisibleGlyph(0x201e) ? 15 : 10);
  });
});

describe("module font umlaut integrity", () => {
  it.each(MODULE_FONTS)("%s draws visible umlaut glyphs", (file) => {
    const font = new BdfMetrics(file, fontPath(file));
    for (const [cp, name] of UMLAUTS) {
      expect(font.hasVisibleGlyph(cp), `${file}: ${name} (ENCODING ${cp})`).toBe(true);
    }
  });

  it("spleen-5x8.bdf stays out of the registry: its umlaut stubs are empty", () => {
    const parsed = parseBdf(fontPath("spleen-5x8.bdf"));
    for (const [cp, name] of UMLAUTS) {
      const glyph = parsed.glyphs.get(cp);
      expect(glyph, name).toBeDefined();
      expect(glyph!.bitmap.every((row) => parseInt(row, 16) === 0)).toBe(true);
    }
  });
});
