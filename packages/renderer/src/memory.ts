import { FontInstance, Renderer } from "./index.js";

/**
 * In-memory Renderer for tests: rasterizes the primitives into a pixel
 * buffer and records text operations. No hardware, no native modules.
 */
export class MemoryRenderer implements Renderer {
  readonly width: () => number;
  readonly height: () => number;
  private pixels: number[][];
  private currentFg: number;
  private currentBg: number;
  private currentBrightness: number;
  private currentFont: FontInstance | null;
  /** Every drawText call, in order, for assertions. */
  readonly textOps: Array<{ text: string; x: number; y: number }> = [];
  private syncCount = 0;

  constructor(w = 192, h = 128) {
    this.width = () => w;
    this.height = () => h;
    this.pixels = Array.from({ length: h }, () => new Array(w).fill(0));
    this.currentFg = 0xffffff;
    this.currentBg = 0x000000;
    this.currentBrightness = 100;
    this.currentFont = null;
  }

  clear(): Renderer {
    this.pixels = Array.from({ length: this.height() }, () =>
      new Array(this.width()).fill(this.currentBg)
    );
    return this;
  }

  brightness(value: number): Renderer {
    this.currentBrightness = value;
    return this;
  }

  fgColor(color: number): Renderer {
    this.currentFg = color;
    return this;
  }

  bgColor(color: number): Renderer {
    this.currentBg = color;
    return this;
  }

  readFgColor(): number {
    return this.currentFg;
  }

  font(font: FontInstance): Renderer {
    this.currentFont = font;
    return this;
  }

  currentFontOrNull(): FontInstance | null {
    return this.currentFont;
  }

  drawText(text: string, x: number, y: number): Renderer {
    this.textOps.push({ text, x, y });
    return this;
  }

  drawLine(x0: number, y0: number, x1: number, y1: number): Renderer {
    const steep = Math.abs(y1 - y0) > Math.abs(x1 - x0);
    const [a0, a1, b0, b1] = steep ? [y0, y1, x0, x1] : [x0, x1, y0, y1];
    if (a0 > a1) {
      for (let a = a1; a <= a0; a++) {
        const b = Math.round(b1 + ((b0 - b1) * (a - a1)) / (a0 - a1));
        this.plot(steep ? [b, a] : [a, b]);
      }
    } else {
      for (let a = a0; a <= a1; a++) {
        const b = Math.round(b0 + ((b1 - b0) * (a - a0)) / (a1 - a0 || 1));
        this.plot(steep ? [b, a] : [a, b]);
      }
    }
    return this;
  }

  drawRect(x: number, y: number, width: number, height: number): Renderer {
    // outline rectangle, matching the matrix library's drawRect
    this.drawLine(x, y, x + width - 1, y);
    this.drawLine(x, y + height - 1, x + width - 1, y + height - 1);
    this.drawLine(x, y, x, y + height - 1);
    this.drawLine(x + width - 1, y, x + width - 1, y + height - 1);
    return this;
  }

  drawCircle(x0: number, y0: number, radius: number): Renderer {
    // midpoint circle, outline only
    let x = radius;
    let y = 0;
    let err = 1 - radius;
    while (x >= y) {
      for (const [px, py] of [
        [x0 + x, y0 + y],
        [x0 + y, y0 + x],
        [x0 - y, y0 + x],
        [x0 - x, y0 + y],
        [x0 - x, y0 - y],
        [x0 - y, y0 - x],
        [x0 + y, y0 - x],
        [x0 + x, y0 - y],
      ]) {
        this.plot([px, py]);
      }
      y++;
      if (err < 0) {
        err += 2 * y + 1;
      } else {
        x--;
        err += 2 * (y - x) + 1;
      }
    }
    return this;
  }

  fill(): Renderer {
    for (const row of this.pixels) {
      row.fill(this.currentFg);
    }
    return this;
  }

  setPixel(x: number, y: number): Renderer {
    this.plot([x, y]);
    return this;
  }

  sync(): void {
    this.syncCount++;
  }

  /** Get the drawn color at a pixel, 0 if never drawn. */
  pixel(x: number, y: number): number {
    if (y < 0 || y >= this.height() || x < 0 || x >= this.width()) {
      return 0;
    }
    return this.pixels[y][x];
  }

  /** Count of pixels that were ever drawn (non-zero). */
  litPixelCount(): number {
    return this.pixels.reduce(
      (acc, row) => acc + row.reduce((a, c) => a + (c !== 0 ? 1 : 0), 0),
      0
    );
  }

  syncs(): number {
    return this.syncCount;
  }

  private plot([x, y]: [number, number]): void {
    if (y < 0 || y >= this.height() || x < 0 || x >= this.width()) {
      return;
    }
    this.pixels[y][x] = this.currentFg;
  }
}

/** Test clock: frames advance only when tick() is called. */
export class ManualClock {
  private frame: (() => void) | null = null;
  private running = false;
  ticks = 0;

  start(onFrame: () => void): void {
    this.frame = onFrame;
    this.running = true;
  }

  stop(): void {
    this.running = false;
    this.frame = null;
  }

  isRunning(): boolean {
    return this.running;
  }

  tick(): void {
    if (!this.running || !this.frame) {
      throw new Error("ManualClock.tick() before start()");
    }
    this.ticks++;
    this.frame();
  }
}
