import * as fs from "fs/promises";
import * as path from "path";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";
import { ImageToIcon } from "@uschi/shared";

/**
 * The image slider: cycles through every image in a folder, five seconds
 * each, ported from the original ImageSlider child. Images are loaded
 * with the shared ImageToIcon (fitted into the draw area, alpha honored).
 *
 * Each image fades in from black over FADE_FRAMES at the fast frame rate,
 * then holds; the module asks the clock for 20ms only while fading and
 * returns to the 1Hz hold rate afterwards (preferredFrameMs).
 */

const HOLD_MS = 5000; // wall-clock hold, frame-rate independent
const FADE_FRAMES = 25; // ~500ms fade at 20ms
const FADE_FRAME_MS = 20;

export type Pixel = { r: number; g: number; b: number; a: number };

/** Only jpg/jpeg/png files, in directory order. */
export function filterImageFiles(files: string[]): string[] {
  return files.filter((file) => {
    const extension = path.extname(file).toLowerCase();
    return extension === ".jpg" || extension === ".png" || extension === ".jpeg";
  });
}

export class ImageSliderModule implements Module {
  readonly name = "imageslider";
  private folder: string;
  private loadingFont?: FontInstance;
  private images: Pixel[][][] = [];
  private index = 0;
  private fadeFrame = 0;
  private holdStartedAt: number | null = null;
  private loading = false;
  private loadError: string | null = null;

  constructor(folder: string, loadingFont?: FontInstance, images?: Pixel[][][]) {
    this.folder = folder;
    this.loadingFont = loadingFont;
    if (images) {
      this.images = images;
    }
  }

  async start(): Promise<void> {
    // images are loaded lazily on the first draw, when the renderer size
    // is known; loading here would need the matrix dimensions too early
  }

  /** Loads every image up front: no race, display order = directory order. */
  async load(width: number, height: number): Promise<void> {
    if (!this.folder.endsWith("/")) {
      this.folder = `${this.folder}/`;
    }
    const files = filterImageFiles(await fs.readdir(this.folder));
    if (!files.length) {
      throw new Error(`No Images found in folder: ${this.folder}`);
    }
    this.images = await Promise.all(
      files.map(async (file) => {
        const icon = new ImageToIcon({
          pathToImage: `${this.folder}${file}`,
          targetWidth: width,
          targetHeight: height,
          crop: false,
        });
        return (await icon.getPixelArrayAsync()) as Pixel[][];
      })
    );
    this.loadError = null;
    this.fadeFrame = 0;
    this.holdStartedAt = null;
  }

  /** Fast loop while fading, the 1Hz hold rate otherwise. */
  preferredFrameMs(): number {
    return this.fadeFrame < FADE_FRAMES ? FADE_FRAME_MS : 1000;
  }

  draw(renderer: Renderer, area: DrawArea): void {
    if (!this.images.length) {
      if (this.loadError !== null) {
        return; // loading failed; the panel stays dark and the error is logged
      }
      if (!this.loading) {
        this.loading = true;
        this.load(area.width, area.height)
          .catch((error) => {
            this.loadError = error instanceof Error ? error.message : String(error);
            console.error(`[imageslider] ${this.loadError}`);
          })
          .finally(() => {
            this.loading = false;
          });
      }
      if (this.loadingFont) {
        renderer
          .fgColor(0xffffff)
          .font(this.loadingFont)
          .drawText("loading images...", area.x + 4, area.y + 4);
      }
      return;
    }

    const alpha = this.fadeFrame >= FADE_FRAMES ? 1 : this.fadeFrame / FADE_FRAMES;
    const image = this.images[this.index % this.images.length];
    const scale = (value: number) => Math.round(value * alpha);
    for (let x = 0; x < image.length && x < area.width; x++) {
      const column = image[x];
      for (let y = 0; y < column.length && y < area.height; y++) {
        const pixel = column[y];
        if (pixel.a < 128) {
          continue;
        }
        renderer
          .fgColor((scale(pixel.r) << 16) | (scale(pixel.g) << 8) | scale(pixel.b))
          .setPixel(area.x + x, area.y + y);
      }
    }

    if (this.fadeFrame < FADE_FRAMES) {
      this.fadeFrame++;
      return;
    }
    // wall-clock hold: frames are not a time unit (see RotationModule)
    if (this.holdStartedAt === null) {
      this.holdStartedAt = Date.now();
      return;
    }
    if (Date.now() - this.holdStartedAt >= HOLD_MS) {
      this.holdStartedAt = null;
      this.fadeFrame = 0;
      this.index++;
    }
  }
}
