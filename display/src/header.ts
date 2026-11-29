import { Renderer } from "@uschi/renderer";
import { FontInstance } from "@uschi/renderer";

/**
 * The display chrome: Uschi title, separator line, and the time/date
 * toggle in the header. Frame-driven (no setInterval): the toggle flips
 * deterministically from the frame counter, so nothing leaks.
 * Weather in the header arrives with the Weather module (Step 4, batch 2).
 */
export class DisplayHeader {
  private titleFont: FontInstance;
  private textFont: FontInstance;

  constructor(fonts: { titleFont: FontInstance; textFont: FontInstance }) {
    this.titleFont = fonts.titleFont;
    this.textFont = fonts.textFont;
  }

  draw(renderer: Renderer, frame: number): void {
    const height = renderer.height();

    // title + header line
    renderer.fgColor(0x075078);
    renderer.font(this.titleFont);
    renderer.drawText("Uschi", 150, 2);
    renderer.drawLine(2, 24, renderer.width() - 2, 24);

    // time/date toggle, flipping every 5 seconds of frames
    const now = new Date();
    renderer.fgColor(0xffffff);
    renderer.font(this.textFont);
    const showDate = Math.floor(frame / 5) % 2 === 1;
    const text = showDate
      ? now.toLocaleDateString("de-DE", { year: "2-digit", month: "2-digit", day: "2-digit" })
      : now.toLocaleString("de-DE", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    renderer.drawText(text, 150, 14);

    // footer line
    renderer.fgColor(0x075078);
    renderer.drawLine(2, height - 10, renderer.width() - 2, height - 10);
  }
}
