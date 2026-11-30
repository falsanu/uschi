import { GifReader } from "omggif";

/**
 * Animated GIF decoding into the pixel array shape the Renderer draws with:
 * [frame][x][y] -> {r,g,b,a}. Each frame is composited over the previous one
 * (GIF frames are patches with disposal rules), then contained into the
 * target box with nearest-neighbor scaling - letterbox pixels stay
 * transparent, matching ImageToIcon with crop: false.
 */

export type GifPixel = { r: number; g: number; b: number; a: number };

export interface DecodedGif {
  frames: GifPixel[][][];
  /** Display duration per frame in ms, already clamped to at least MIN_FRAME_MS. */
  frameMs: number[];
}

/** Frame rate floor: nothing animates faster than the screensaver loop. */
export const MIN_FRAME_MS = 20;

export function decodeGif(buffer: Uint8Array, targetWidth: number, targetHeight: number): DecodedGif {
  const reader = new GifReader(buffer);
  const canvasWidth = reader.width;
  const canvasHeight = reader.height;
  let canvas = new Uint8Array(canvasWidth * canvasHeight * 4); // zeroed = fully transparent
  const frames: GifPixel[][][] = [];
  const frameMs: number[] = [];

  for (let i = 0; i < reader.numFrames(); i++) {
    const info = reader.frameInfo(i);
    const restorePrevious = info.disposal === 3 ? new Uint8Array(canvas) : null;
    reader.decodeAndBlitFrameRGBA(i, canvas);
    frames.push(containToPixels(canvas, canvasWidth, canvasHeight, targetWidth, targetHeight));
    // delay is stored in 1/100 s; 0 means unspecified and gets the floor too
    frameMs.push(Math.max((info.delay || 0) * 10, MIN_FRAME_MS));

    if (restorePrevious !== null) {
      canvas = restorePrevious;
    } else if (info.disposal === 2) {
      // browsers clear the patch region to transparency, not to the
      // (widely ignored) background color
      clearPatchRect(canvas, canvasWidth, info);
    }
  }
  return { frames, frameMs };
}

function clearPatchRect(canvas: Uint8Array, canvasWidth: number, info: { x: number; y: number; width: number; height: number }): void {
  for (let y = info.y; y < info.y + info.height; y++) {
    const rowStart = (y * canvasWidth + info.x) * 4;
    canvas.fill(0, rowStart, rowStart + info.width * 4);
  }
}

/** Nearest-neighbor "contain": the canvas fits into the target box, centered,
 * letterbox pixels are transparent (a = 0). Pixel art stays crisp. */
function containToPixels(
  canvas: Uint8Array,
  canvasWidth: number,
  canvasHeight: number,
  targetWidth: number,
  targetHeight: number
): GifPixel[][] {
  const scale = Math.min(targetWidth / canvasWidth, targetHeight / canvasHeight);
  const drawnWidth = Math.max(1, Math.round(canvasWidth * scale));
  const drawnHeight = Math.max(1, Math.round(canvasHeight * scale));
  const offsetX = Math.floor((targetWidth - drawnWidth) / 2);
  const offsetY = Math.floor((targetHeight - drawnHeight) / 2);

  const pixels: GifPixel[][] = [];
  for (let x = 0; x < targetWidth; x++) {
    pixels[x] = [];
    for (let y = 0; y < targetHeight; y++) {
      const inside =
        x >= offsetX && x < offsetX + drawnWidth && y >= offsetY && y < offsetY + drawnHeight;
      if (!inside) {
        pixels[x][y] = { r: 0, g: 0, b: 0, a: 0 };
        continue;
      }
      const sx = Math.min(canvasWidth - 1, Math.floor((x - offsetX) / scale));
      const sy = Math.min(canvasHeight - 1, Math.floor((y - offsetY) / scale));
      const idx = (sy * canvasWidth + sx) * 4;
      pixels[x][y] = {
        r: canvas[idx],
        g: canvas[idx + 1],
        b: canvas[idx + 2],
        a: canvas[idx + 3],
      };
    }
  }
  return pixels;
}
