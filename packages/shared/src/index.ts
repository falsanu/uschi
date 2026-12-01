import * as path from "path";
import { Renderer } from "@uschi/renderer";
import { FontInstance } from "@uschi/renderer";

export * from "./utils.js";

/** Resolve an asset inside this package (fonts, weather-icons) without depending on cwd. */
export function assetPath(relative: string): string {
  return path.join(import.meta.dirname, "..", "assets", relative);
}

export * from "./ImageToIcon.js";
export * from "./GifToFrames.js";

/**
 * Draws wrapped text with a font, left-aligned. Pure replacement for the
 * old drawTextLineHelper that depended on the native library's
 * LayoutUtils: this one works against any Renderer, including the fake.
 */
export function drawTextLine(
  renderer: Renderer,
  text: string,
  x: number,
  y: number,
  font: FontInstance,
  maxWidth: number,
  multiLine = false
) {
  const lines = wrapText(text, font, maxWidth);
  const chosen = multiLine ? lines : lines.slice(0, 1);
  chosen.forEach((line, index) => {
    renderer.drawText(line, x, y + index * (font.height() + 1));
  });
}

/** Greedy word wrap by measured font width. */
export function wrapText(text: string, font: FontInstance, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.stringWidth(candidate) <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) {
    lines.push(current);
  }
  return lines;
}
