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
  /** true: a live level bar under the lines ("Ich höre zu", fed by {type:"level"}) */
  meter?: unknown;
}

export interface LevelMessage {
  type: "level";
  /** 0..1, 0.5 = the speech threshold of the recording */
  level?: unknown;
}

const DEFAULT_SECONDS = 12;
const MAX_SECONDS = 60;
const MARGIN = 2;
const LINE_GAP = 1;
/** the level bar: height, gap above it, and how fast it falls without updates */
const METER_HEIGHT = 4;
const METER_GAP = 2;
const METER_STALE_MS = 400;
/** frame interval while the bar is shown, so it moves on 1 Hz modules too */
export const METER_FRAME_MS = 100;
const METER_COLOR = 0x00c020;
const METER_LOUD_COLOR = 0xffc000;
const METER_TICK_COLOR = 0x808080;

export class VoiceBanner {
  private lines: BannerLine[] = [];
  private until = 0;
  private meter = false;
  private level = 0;
  private levelAt = 0;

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
    this.meter = this.until > 0 && message.meter === true;
    this.level = 0;
  }

  /** A live mic level for the bar; ignored unless a meter banner is shown. */
  setLevel(message: LevelMessage): void {
    const level = Number(message.level);
    if (!this.meter || !Number.isFinite(level)) {
      return;
    }
    this.level = Math.min(Math.max(level, 0), 1);
    this.levelAt = this.now();
  }

  /** The level bar wants a faster frame loop while it is shown. */
  preferredFrameMs(): number | null {
    return this.meter && this.visible() ? METER_FRAME_MS : null;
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
    const meterHeight = this.meter ? METER_GAP + METER_HEIGHT : 0;
    const fit = Math.max(1, Math.floor((area.height - 2 * MARGIN - meterHeight) / lineHeight));
    const shown = rows.slice(-fit);
    const boxHeight = Math.min(area.height, shown.length * lineHeight + 2 * MARGIN + meterHeight);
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
    if (this.meter) {
      this.drawMeter(renderer, area.x + MARGIN, boxY + boxHeight - MARGIN - METER_HEIGHT, width);
    }
  }

  /**
   * The level bar: green up to the speech threshold (the grey tick in the
   * middle), yellow above it. Without fresh levels it drops to zero, so a
   * stalled mic never shows a frozen bar.
   */
  private drawMeter(renderer: Renderer, x: number, y: number, width: number): void {
    const level = this.now() - this.levelAt > METER_STALE_MS ? 0 : this.level;
    const filled = Math.round(level * width);
    const tick = x + Math.round(width / 2);
    for (let row = 0; row < METER_HEIGHT; row++) {
      if (filled > 0) {
        renderer.fgColor(level >= 0.5 ? METER_LOUD_COLOR : METER_COLOR);
        renderer.drawLine(x, y + row, x + filled - 1, y + row);
      }
      renderer.fgColor(METER_TICK_COLOR).setPixel(tick, y + row);
    }
  }
}
