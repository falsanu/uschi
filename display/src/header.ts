import { Renderer } from "@uschi/renderer";
import { FontInstance } from "@uschi/renderer";

/** Anything that can draw itself into the header at a fixed position (the weather widget). */
export interface HeaderWidget {
  draw(renderer: Renderer, x: number, y: number): void;
}

/** A round 5x5 dot: the columns to leave out at each end of a row. */
const DOT_INSET = [1, 0, 0, 0, 1];
const DOT_SIZE = DOT_INSET.length;

/**
 * The display chrome: Uschi title, separator line, and the time/date
 * toggle in the header. Frame-driven (no setInterval): the toggle flips
 * deterministically from the frame counter, so nothing leaks.
 */
export class DisplayHeader {
  private titleFont: FontInstance;
  private textFont: FontInstance;
  private weatherWidget: HeaderWidget | null;
  /** Wake word active? null until the host said so: no dot. */
  private listening: boolean | null = null;

  constructor(
    fonts: { titleFont: FontInstance; textFont: FontInstance },
    options: { weather?: HeaderWidget } = {}
  ) {
    this.titleFont = fonts.titleFont;
    this.textFont = fonts.textFont;
    this.weatherWidget = options.weather ?? null;
  }

  /** The voice loop's state (#2): green dot = "Hey Uschi" works, red = it does not. */
  setListening(listening: boolean): void {
    this.listening = listening;
  }

  draw(renderer: Renderer, frame: number): void {
    const height = renderer.height();

    // title + header line
    renderer.fgColor(0x075078);
    renderer.font(this.titleFont);
    renderer.drawText("Uschi", 150, 2);
    renderer.drawLine(2, 24, renderer.width() - 2, 24);
    if (this.listening !== null) {
      this.drawDot(renderer, 142, 7, this.listening ? 0x00c020 : 0xd00000);
    }

    // time/date toggle, flipping every 5 seconds of wall clock -
    // wall-clock based because modules run at different frame rates
    // (1Hz default, 20ms screensaver) and the flip must stay at 5s
    const now = new Date();
    const showDate = Math.floor(now.getTime() / 5000) % 2 === 1;
    renderer.fgColor(0xffffff);
    renderer.font(this.textFont);
    const text = showDate
      ? now.toLocaleDateString("de-DE", { year: "2-digit", month: "2-digit", day: "2-digit" })
      : now.toLocaleString("de-DE", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    renderer.drawText(text, 150, 14);

    // weather widget in the header, like the GUI era
    if (this.weatherWidget) {
      this.weatherWidget.draw(renderer, 12, 10);
    }

    // footer line
    renderer.fgColor(0x075078);
    renderer.drawLine(2, height - 10, renderer.width() - 2, height - 10);
  }

  private drawDot(renderer: Renderer, x: number, y: number, color: number): void {
    renderer.fgColor(color);
    DOT_INSET.forEach((inset, row) => {
      for (let column = inset; column < DOT_SIZE - inset; column++) {
        renderer.setPixel(x + column, y + row);
      }
    });
  }
}
