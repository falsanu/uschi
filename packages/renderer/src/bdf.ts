import * as fs from "fs";
import { FontInstance } from "./index.js";

/**
 * BDF font metrics, parsed in pure TypeScript. This replaces the native
 * addon's stringWidth for layout decisions: the addon iterates the raw
 * UTF-8 bytes and looks each one up as a Latin-1 codepoint, so umlauts
 * measure as two glyphs ("ä" -> "Ã" + "¤" -> 10px instead of 5px) and
 * wrapping/scrolling breaks on German text. Here the text is iterated
 * by Unicode codepoint and measured with the glyph's real DWIDTH - the
 * same advance width the native DrawText moves by when rendering.
 */

export interface BdfGlyph {
  /** Advance width (DWIDTH) in pixels - what DrawGlyph returns. */
  width: number;
  /** Raw BDF bitmap rows, hex strings as written in the file. */
  bitmap: string[];
}

export interface ParsedBdf {
  height: number;
  glyphs: Map<number, BdfGlyph>;
}

/** Parses ENCODING, DWIDTH and BITMAP rows of a BDF file. */
export function parseBdf(bdfPath: string): ParsedBdf {
  const content = fs.readFileSync(bdfPath, "latin1");
  const bbox = content.match(/^FONTBOUNDINGBOX (\d+) (\d+)/m);
  const glyphs = new Map<number, BdfGlyph>();
  let encoding: number | null = null;
  let width: number | null = null;
  let bitmap: string[] | null = null;
  for (const line of content.split("\n")) {
    const enc = line.match(/^ENCODING (\d+)/);
    if (enc) {
      encoding = Number(enc[1]);
      continue;
    }
    const dw = line.match(/^DWIDTH (\d+)/);
    if (dw && encoding !== null) {
      width = Number(dw[1]);
      continue;
    }
    if (line.startsWith("BITMAP")) {
      bitmap = [];
      continue;
    }
    if (bitmap !== null) {
      if (line.startsWith("ENDCHAR")) {
        if (encoding !== null && width !== null) {
          glyphs.set(encoding, { width, bitmap });
        }
        encoding = null;
        width = null;
        bitmap = null;
      } else if (/^[0-9A-Fa-f]+$/.test(line.trim())) {
        bitmap.push(line.trim());
      }
    }
  }
  return { height: bbox ? Number(bbox[2]) : 8, glyphs };
}

/**
 * FontInstance whose stringWidth counts real Unicode codepoints.
 * Used for layout; drawing still goes through the native Font.
 */
export class BdfMetrics implements FontInstance {
  readonly name: string;
  private parsed: ParsedBdf;

  constructor(name: string, bdfPath: string) {
    this.name = name;
    this.parsed = parseBdf(bdfPath);
  }

  stringWidth(text: string): number {
    // NFC: German text may arrive decomposed (A + U+0308) or composed
    // (U+00C4); the font only has the composed glyphs
    let sum = 0;
    for (const ch of text.normalize("NFC")) {
      // for..of iterates by codepoint, unlike the native byte loop
      sum += this.parsed.glyphs.get(ch.codePointAt(0)!)?.width ?? 0;
    }
    return sum;
  }

  height(): number {
    return this.parsed.height;
  }

  /** True when the glyph exists and draws at least one pixel. */
  hasVisibleGlyph(codepoint: number): boolean {
    const glyph = this.parsed.glyphs.get(codepoint);
    return !!glyph && glyph.bitmap.some((row) => parseInt(row, 16) !== 0);
  }
}
