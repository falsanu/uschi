import { describe, expect, it } from "vitest";
import { GifWriter, GifReader } from "omggif";
import { decodeGif, MIN_FRAME_MS } from "../src/GifToFrames";

// helpers to build tiny animated GIFs with omggif's own writer, so the
// decoder is tested against real GIF89a bytes (palette, patches, delays)

const RED = 0xff0000;
const BLUE = 0x0000ff;

function twoFrameGif(delay0: number, delay1: number): Uint8Array {
  const buf = new Uint8Array(1024);
  const writer = new GifWriter(buf, 2, 2, { palette: [RED, BLUE] });
  writer.addFrame(0, 0, 2, 2, [0, 0, 0, 0], { delay: delay0 });
  writer.addFrame(0, 0, 2, 2, [1, 1, 1, 1], { delay: delay1 });
  writer.end();
  return buf.subarray(0, writer.getOutputBufferPosition());
}

describe("decodeGif", () => {
  it("decodes every frame with its pixels and clamped delay", () => {
    // note: omggif's reader inherits the previous frame's delay when a
    // frame has no graphics control extension, so the floor is tested
    // with an explicit 10ms delay instead of an omitted one
    const decoded = decodeGif(twoFrameGif(10, 1), 2, 2);
    expect(decoded.frames).toHaveLength(2);
    expect(decoded.frameMs).toEqual([100, MIN_FRAME_MS]); // 10ms -> the 20ms floor
    expect(decoded.frames[0][0][0]).toMatchObject({ r: 255, g: 0, b: 0, a: 255 });
    expect(decoded.frames[1][1][1]).toMatchObject({ r: 0, g: 0, b: 255, a: 255 });
  });

  it("contains an off-aspect canvas with a transparent letterbox", () => {
    // 2x2 gif into a 4x4 target: drawn 4x4 (both axes scale by 2)
    const decoded = decodeGif(twoFrameGif(10, 10), 4, 4);
    const frame = decoded.frames[0];
    expect(frame).toHaveLength(4);
    // scaled-up red covers the whole target: aspect is square like the box
    expect(frame[0][0]).toMatchObject({ r: 255, a: 255 });
    // a wide 4x1 gif into 4x4: letterboxed vertically
    const buf = new Uint8Array(1024);
    const writer = new GifWriter(buf, 4, 1, { palette: [RED, 0x000000] });
    writer.addFrame(0, 0, 4, 1, [0, 0, 0, 0], { delay: 5 });
    writer.end();
    const wide = decodeGif(buf.subarray(0, writer.getOutputBufferPosition()), 4, 4);
    expect(wide.frames[0][0][0].a).toBe(0); // letterbox row above (y=0)
    expect(wide.frames[0][0][1].a).toBe(255); // the drawn strip (y=1)
    expect(wide.frames[0][0][2].a).toBe(0); // letterbox row below (y=2)
    expect(wide.frames[0][0][1].r).toBe(255); // and it is red
  });

  it("composites patches and honors disposal 3 (restore to previous)", () => {
    const buf = new Uint8Array(1024);
    const writer = new GifWriter(buf, 2, 2, { palette: [RED, BLUE] });
    writer.addFrame(0, 0, 2, 2, [0, 0, 0, 0], { delay: 5 }); // red, kept in place
    writer.addFrame(0, 0, 2, 2, [1, 1, 1, 1], { delay: 5, disposal: 3 }); // blue, disposed after
    writer.addFrame(0, 0, 1, 1, [0, 0, 0, 0], { delay: 5, transparent: 0 }); // transparent patch
    writer.end();
    const decoded = decodeGif(buf.subarray(0, writer.getOutputBufferPosition()), 2, 2);
    expect(decoded.frames[1][0][0]).toMatchObject({ r: 0, b: 255, a: 255 }); // blue shows
    // frame 2 is transparent in its patch: what shows through is the canvas
    // before the disposed blue frame, i.e. red
    expect(decoded.frames[2][0][0]).toMatchObject({ r: 255, a: 255 });
  });

  it("throws on non-gif buffers", () => {
    expect(() => decodeGif(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), 2, 2)).toThrow();
  });

  it("round-trips a reader against the writer (sanity)", () => {
    const buf = twoFrameGif(7, 8);
    const reader = new GifReader(buf);
    expect(reader.numFrames()).toBe(2);
    expect(reader.frameInfo(0).delay).toBe(7);
  });
});
