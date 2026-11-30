import { LedMatrix, LedMatrixInstance, Font } from "rpi-led-matrix";
import { matrixOptions, runtimeOptions } from "@uschi/shared/dist/config";
import { FontInstance, FrameClock, Renderer } from "./index";
import { BdfMetrics } from "./bdf";

/**
 * The real Renderer: wraps the rpi-led-matrix native driver. Everything
 * native lives behind this file - modules never import it.
 */
export class RealRenderer implements Renderer {
  private matrix: LedMatrixInstance;

  constructor() {
    this.matrix = new LedMatrix(matrixOptions, runtimeOptions);
    this.matrix.clear();
  }

  width(): number {
    return this.matrix.width();
  }

  height(): number {
    return this.matrix.height();
  }

  clear(): Renderer {
    this.matrix.clear();
    return this;
  }

  brightness(value: number): Renderer {
    this.matrix.brightness(value);
    return this;
  }

  fgColor(color: number): Renderer {
    this.matrix.fgColor(color);
    return this;
  }

  bgColor(color: number): Renderer {
    this.matrix.bgColor(color);
    return this;
  }

  readFgColor(): number {
    return this.matrix.fgColor() as unknown as number;
  }

  font(font: FontInstance): Renderer {
    // loadFont() hands out a metrics handle; the matrix needs the native
    // Font it carries (anything else, e.g. test fakes, passes through)
    this.matrix.font(((font as FontHandle).native ?? font) as any);
    return this;
  }

  drawText(text: string, x: number, y: number): Renderer {
    // NFC, like BdfMetrics.stringWidth: decomposed umlauts (A + U+0308)
    // have no glyphs in the fonts, composed ones do
    this.matrix.drawText(text.normalize("NFC"), x, y);
    return this;
  }

  drawLine(x0: number, y0: number, x1: number, y1: number): Renderer {
    this.matrix.drawLine(x0, y0, x1, y1);
    return this;
  }

  drawRect(x: number, y: number, width: number, height: number): Renderer {
    this.matrix.drawRect(x, y, width, height);
    return this;
  }

  drawCircle(x: number, y: number, radius: number): Renderer {
    this.matrix.drawCircle(x, y, radius);
    return this;
  }

  fill(): Renderer {
    this.matrix.fill();
    return this;
  }

  setPixel(x: number, y: number): Renderer {
    this.matrix.setPixel(x, y);
    return this;
  }

  sync(): void {
    this.matrix.sync();
  }
}

/**
 * The proven frame loop from the Gui era: redraw one second after each
 * finished sync. This exact pattern is stable on the panel (ADR-0001);
 * do not "improve" it without a flicker gate. frameMs only changes the
 * delay between syncs (the screensaver uses the 20 ms loop it always had).
 */
export class RealClock {
  private matrix: LedMatrixInstance;
  /** Delay before the next frame; modules may change it while running. */
  frameMs: number;
  private stopped = false;

  constructor(renderer: RealRenderer, frameMs = 1000) {
    this.matrix = (renderer as any).matrix;
    this.frameMs = frameMs;
  }

  start(onFrame: () => void): void {
    this.matrix.afterSync(() => {
      if (this.stopped) {
        return;
      }
      setTimeout(() => {
        if (this.stopped) {
          return;
        }
        onFrame();
        this.matrix.sync();
      }, this.frameMs);
    });
    onFrame();
    this.matrix.sync();
  }

  stop(): void {
    this.stopped = true;
  }
}

/**
 * A FontInstance whose stringWidth counts Unicode codepoints (see ./bdf):
 * layout uses the parsed BDF metrics, drawing goes through the native Font
 * exposed as .native - RealRenderer.font() unwraps it for the matrix.
 */
export interface FontHandle extends FontInstance {
  native: unknown;
}

/** Loads a BDF font from the shared assets. */
export function loadFont(fileName: string): FontInstance {
  const path = fontPath(fileName);
  const metrics = new BdfMetrics(fileName, path);
  const handle: FontHandle = {
    stringWidth: (text: string) => metrics.stringWidth(text),
    height: () => metrics.height(),
    native: new Font(fileName, path),
  };
  return handle;
}

export function fontPath(fileName: string): string {
  // assets live in @uschi/shared; resolve without depending on cwd
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const shared = require.resolve("@uschi/shared/dist/config");
  const sharedDir = shared.substring(0, shared.lastIndexOf("/dist/"));
  return `${sharedDir}/assets/fonts/${fileName}`;
}
