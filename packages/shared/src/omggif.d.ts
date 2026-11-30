/**
 * Minimal type declarations for omggif 1.x (the package ships no types).
 * Only the surface uschi uses: GifReader for decoding in @uschi/shared,
 * GifWriter for building test GIFs in the test suites.
 */
declare module "omggif" {
  export interface GifFrameInfo {
    x: number;
    y: number;
    width: number;
    height: number;
    has_local_palette: boolean;
    transparent_index: number | null;
    interlaced: boolean;
    /** Frame delay in 1/100 s, straight from the Graphics Control Extension. */
    delay: number;
    disposal: number;
  }

  export class GifReader {
    width: number;
    height: number;
    constructor(buf: Uint8Array);
    numFrames(): number;
    frameInfo(frame: number): GifFrameInfo;
    /** Decodes frame |frame| into |pixels| (RGBA, full canvas size); transparent
     * patch pixels are left untouched, so compositing works by blitting in place. */
    decodeAndBlitFrameRGBA(frame: number, pixels: Uint8Array): void;
  }

  export class GifWriter {
    constructor(
      buf: Uint8Array,
      width: number,
      height: number,
      gopts: { loop?: number | null; palette?: number[] | null }
    );
    addFrame(
      x: number,
      y: number,
      w: number,
      h: number,
      indexed_pixels: number[] | Uint8Array,
      opts?: {
        palette?: number[];
        /** Frame delay in 1/100 s. */
        delay?: number;
        disposal?: number;
        transparent?: number;
      }
    ): number;
    end(): number;
  }
}
