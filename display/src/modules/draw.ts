import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";
import { drawTextLine } from "@uschi/shared";

/**
 * The drawer: an interactive module. The parent (DrawService) spawns the
 * display child with an IPC channel and forwards socket messages from
 * the frontend; the module accumulates points and renders them on the
 * frame clock. Ported from the original Draw child, fixing the IPC
 * defects from #15: coordinates are validated, only "draw" and
 * "message" are accepted, and unknown message types are dropped.
 */

const MAX_POINTS = 5000; // cap so a long session cannot lag the frame loop

export type DrawMessage = { type?: string; data?: any };

/** A validated draw point in absolute matrix coordinates. */
type Point = { x: number; y: number };

export class DrawModule implements Module {
  readonly name = "draw";
  private textFont: FontInstance;
  private points: Point[] = [];
  private latest: Point | null = null;
  private text: string | null = null;

  constructor(textFont: FontInstance) {
    this.textFont = textFont;
  }

  /** IPC entry point: called by the display child for every parent message. */
  onMessage(message: DrawMessage | null): void {
    const msg: DrawMessage = message ?? {};
    if (msg.type === "message") {
      // a text message replaces the drawing, like the old child's clear()
      this.text = typeof msg.data === "string" ? msg.data : String(msg.data ?? "");
      this.points = [];
      this.latest = null;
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
    const point = { x: Math.round(x), y: Math.round(y) };
    this.points.push(point);
    if (this.points.length > MAX_POINTS) {
      this.points.shift();
    }
    this.latest = point;
    this.text = null;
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

    if (this.text !== null) {
      const oldColor = renderer.readFgColor();
      renderer.fgColor(0xffffff).font(this.textFont);
      drawTextLine(
        renderer,
        this.text,
        10,
        Math.floor(height / 2) - 4,
        this.textFont,
        width - 20,
        true
      );
      renderer.fgColor(oldColor);
      return;
    }

    // points are drawn at their absolute matrix coordinates; out-of-bounds
    // points (the socket can deliver anything) are skipped, not clamped
    const oldColor = renderer.readFgColor();
    renderer.fgColor(0xff0000);
    for (const point of this.points) {
      if (point.x < 0 || point.x >= width || point.y < 0 || point.y >= height) {
        continue;
      }
      renderer.drawCircle(point.x, point.y, 1);
    }
    renderer.fgColor(oldColor);

    // coords of the last point, in the footer zone below the footer line
    if (this.latest) {
      renderer.fgColor(0xffffff).font(this.textFont);
      renderer.drawText(`x: ${this.latest.x}`, 10, height - 8);
      renderer.drawText(`y: ${this.latest.y}`, 40, height - 8);
      renderer.fgColor(oldColor);
    }
  }
}
