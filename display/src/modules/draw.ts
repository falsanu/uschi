import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";
import { wrapText } from "@uschi/shared";

/**
 * The drawer: an interactive module. The display child (its only host
 * process, ADR-0008) forwards the parent's IPC messages to it while it
 * is the active module; the module accumulates points and renders them
 * on the frame clock. Ported from the original Draw child, fixing the
 * IPC defects from #15: coordinates are validated, only "draw" and
 * "message" are accepted, and unknown message types are dropped.
 *
 * Text and drawing coexist: a text message adds styled text, a draw
 * point adds to the stroke - neither wipes the other. The clear message
 * removes them separately ("text" / "drawing") or both.
 *
 * A text message can carry styling: font ("5x8" | "6x12" | "8x16"),
 * align ("left" | "center" | "right") and color ("#rrggbb"). Unknown
 * or missing values fall back to the last used style.
 */

const MAX_POINTS = 5000; // cap so a long session cannot lag the frame loop

/** The three text styles the frontend can choose from. */
export type DrawFontKey = "5x8" | "6x12" | "8x16";
export type DrawAlign = "left" | "center" | "right";
export type DrawFonts = Record<DrawFontKey, FontInstance>;

export type DrawMessage = {
  type?: string;
  data?: any;
  font?: string;
  align?: string;
  color?: string;
};

/** A validated draw point in absolute matrix coordinates, in its pen color. */
type Point = { x: number; y: number; color: number };

/** "#rrggbb" (or "rrggbb") -> 0xRRGGBB; anything else -> null. */
function parseColor(value: unknown): number | null {
  if (typeof value !== "string") {
    return null;
  }
  const hex = value.replace(/^#/, "").toLowerCase();
  if (!/^[0-9a-f]{6}$/.test(hex)) {
    return null;
  }
  return parseInt(hex, 16);
}

export class DrawModule implements Module {
  readonly name = "draw";
  private fonts: DrawFonts;
  private points: Point[] = [];
  private latest: Point | null = null;
  private text: string | null = null;
  private textFontKey: DrawFontKey = "5x8";
  private textAlign: DrawAlign = "left";
  private textColor = 0xffffff;
  private penColor = 0xff0000; // last used pen color, red like the LED look

  constructor(fonts: DrawFonts) {
    this.fonts = fonts;
  }

  /** IPC entry point: called by the display child for every parent message. */
  onMessage(message: DrawMessage | null): void {
    const msg: DrawMessage = message ?? {};
    if (msg.type === "message") {
      // a text message adds styled text; the drawing stays
      this.text = typeof msg.data === "string" ? msg.data : String(msg.data ?? "");
      if (msg.font === "5x8" || msg.font === "6x12" || msg.font === "8x16") {
        this.textFontKey = msg.font;
      }
      if (msg.align === "left" || msg.align === "center" || msg.align === "right") {
        this.textAlign = msg.align;
      }
      const color = parseColor(msg.color);
      if (color !== null) {
        this.textColor = color;
      }
      return;
    }
    if (msg.type === "clear") {
      // target: "text" wipes only the text, "drawing" only the points;
      // anything else clears the whole panel
      if (msg.data === "text") {
        this.text = null;
      } else if (msg.data === "drawing") {
        this.points = [];
        this.latest = null;
      } else {
        this.clear();
      }
      return;
    }
    if (msg.type !== "draw") {
      // unknown types are dropped, not treated as draw positions (#15)
      console.log(`[draw] ignoring message of unknown type: ${msg.type}`);
      return;
    }
    const x = Number(msg.data?.x);
    const y = Number(msg.data?.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const color = parseColor(msg.color);
    if (color !== null) {
      this.penColor = color;
    }
    const point = { x: Math.round(x), y: Math.round(y), color: this.penColor };
    this.points.push(point);
    if (this.points.length > MAX_POINTS) {
      this.points.shift();
    }
    this.latest = point;
  }

  async start(): Promise<void> {
    // state only lives in memory; nothing to fetch
  }

  /** Clears the drawing (used by tests and future clear-messages). */
  clear(): void {
    this.points = [];
    this.latest = null;
    this.text = null;
  }

  draw(renderer: Renderer, _area: DrawArea): void {
    const width = renderer.width();
    const height = renderer.height();
    const oldColor = renderer.readFgColor();

    // points first: text is drawn on top, so the readable element wins
    // over the scribbles. Out-of-bounds points (the socket can deliver
    // anything) are skipped, not clamped. Each point keeps the pen
    // color it was drawn with.
    for (const point of this.points) {
      if (point.x < 0 || point.x >= width || point.y < 0 || point.y >= height) {
        continue;
      }
      renderer.fgColor(point.color);
      renderer.drawCircle(point.x, point.y, 1);
    }
    renderer.fgColor(oldColor);

    if (this.text !== null) {
      const font = this.fonts[this.textFontKey];
      const margin = 10;
      const lines = wrapText(this.text, font, width - 2 * margin);
      const lineHeight = font.height() + 1;
      const blockHeight = lines.length * lineHeight;
      let y = Math.max(0, Math.floor((height - blockHeight) / 2));

      renderer.fgColor(this.textColor).font(font);
      for (const line of lines) {
        const lineWidth = font.stringWidth(line);
        let x = margin;
        if (this.textAlign === "center") {
          x = Math.floor((width - lineWidth) / 2);
        } else if (this.textAlign === "right") {
          x = width - margin - lineWidth;
        }
        renderer.drawText(line, Math.max(0, x), y);
        y += lineHeight;
      }
      renderer.fgColor(oldColor);
    }

    // coords of the last point, in the footer zone below the footer line
    if (this.latest) {
      const smallFont = this.fonts["5x8"];
      renderer.fgColor(0xffffff).font(smallFont);
      renderer.drawText(`x: ${this.latest.x}`, 10, height - 8);
      renderer.drawText(`y: ${this.latest.y}`, 40, height - 8);
      renderer.fgColor(oldColor);
    }
  }
}
