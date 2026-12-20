import { DrawArea, FontInstance, Renderer } from "@uschi/renderer";
import { wrapText } from "@uschi/shared";

/**
 * VoiceBanner (#2): the voice loop's overlay on the LED matrix - what Uschi
 * heard (blue) and what she answers (white), drawn over whatever module
 * runs, for a few seconds. It arrives as {type:"banner", lines, seconds}
 * over the IPC channel and is handled by the dispatcher itself, so it
 * works on every module, not only on the interactive draw module.
 * Pure drawing in the same frame loop: no timer, no extra process.
 */

export interface BannerLine {
  text: string;
  color: number;
}

export interface BannerMessage {
  type: "banner";
  lines?: unknown;
  seconds?: unknown;
}

const DEFAULT_SECONDS = 12;
const MAX_SECONDS = 60;
const MARGIN = 2;
const LINE_GAP = 1;

export class VoiceBanner {
  private lines: BannerLine[] = [];
  private until = 0;

  constructor(
    private font: FontInstance,
    private now: () => number = () => Date.now()
  ) {}

  /** Takes a banner message; an empty line list (or seconds 0) clears it. */
  show(message: BannerMessage): void {
    const raw = Array.isArray(message.lines) ? message.lines : [];
    this.lines = raw
      .map((line: any) => ({
        text: String(line?.text ?? "").replace(/\s+/g, " ").trim(),
        color: Number.isInteger(line?.color) ? Number(line.color) & 0xffffff : 0xffffff,
      }))
      .filter((line) => line.text.length > 0);
    const seconds = Number(message.seconds ?? DEFAULT_SECONDS);
    const clamped = Number.isFinite(seconds) ? Math.min(Math.max(seconds, 0), MAX_SECONDS) : DEFAULT_SECONDS;
    this.until = this.lines.length && clamped > 0 ? this.now() + clamped * 1000 : 0;
  }

  visible(): boolean {
    return this.until > this.now();
  }

  /**
   * Draws the banner as a black box over the content area: as many
   * wrapped lines as fit, the answer gets priority over the transcript
   * (the last lines win when space runs out).
   */
  draw(renderer: Renderer, area: DrawArea): void {
    if (!this.visible()) {
      return;
    }
    const lineHeight = this.font.height() + LINE_GAP;
    const width = area.width - 2 * MARGIN;
    const rows: BannerLine[] = [];
    for (const line of this.lines) {
      for (const text of wrapText(line.text, this.font, width)) {
        rows.push({ text, color: line.color });
      }
    }
    const fit = Math.max(1, Math.floor((area.height - 2 * MARGIN) / lineHeight));
    const shown = rows.slice(-fit);
    const boxHeight = Math.min(area.height, shown.length * lineHeight + 2 * MARGIN);
    const boxY = area.y + area.height - boxHeight;
    // black box: fill the rows line by line (the renderer has no filled rect)
    renderer.fgColor(0x000000);
    for (let y = boxY; y < boxY + boxHeight; y++) {
      renderer.drawLine(area.x, y, area.x + area.width - 1, y);
    }
    renderer.fgColor(0x404040).drawLine(area.x, boxY, area.x + area.width - 1, boxY);
    renderer.font(this.font);
    shown.forEach((row, index) => {
      renderer.fgColor(row.color).drawText(row.text, area.x + MARGIN, boxY + MARGIN + index * lineHeight);
    });
  }
}
