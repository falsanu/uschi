import { describe, expect, it, vi } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { GifWriter } from "omggif";
import { MemoryRenderer } from "@uschi/renderer";
import {
  PixelGifsModule,
  fillFolderFromGiphy,
  filterGifFiles,
  slugForQuery,
  type AnimatedGif,
  type GiphyDeps,
} from "../src/modules/pixelgifs";

const font = { stringWidth: (t: string) => t.length * 5, height: () => 8 };
const area = { x: 3, y: 27, width: 186, height: 82 };

function frameOf(color: number, alpha = 255): { r: number; g: number; b: number; a: number }[][] {
  return [[{ r: (color >> 16) & 0xff, g: (color >> 8) & 0xff, b: color & 0xff, a: alpha }]];
}

function gif(parts: { color: number; ms: number }[]): AnimatedGif {
  // one part = one frame of the gif (a single-pixel grid, painted in its color)
  return {
    frames: parts.map((part) => frameOf(part.color)),
    frameMs: parts.map((part) => part.ms),
  };
}

/** A real 2-frame GIF (red then blue) as gif bytes. */
function twoFrameGifBytes(): Buffer {
  const buf = new Uint8Array(1024);
  const writer = new GifWriter(buf, 2, 2, { palette: [0xff0000, 0x0000ff] });
  writer.addFrame(0, 0, 2, 2, [0, 0, 0, 0], { delay: 10 });
  writer.addFrame(0, 0, 2, 2, [1, 1, 1, 1], { delay: 10 });
  writer.end();
  return Buffer.from(buf.subarray(0, writer.getOutputBufferPosition()));
}

describe("slugForQuery", () => {
  it("slugs a query into a filename-safe lower-case form", () => {
    expect(slugForQuery("Pixel Art!")).toBe("pixel-art");
    expect(slugForQuery("   ")).toBe("query");
  });
});

describe("filterGifFiles", () => {
  it("keeps only gif files, case-insensitive", () => {
    expect(filterGifFiles(["a.gif", "B.GIF", "c.png", "d.txt"])).toEqual(["a.gif", "B.GIF"]);
  });
});

describe("fillFolderFromGiphy", () => {
  it("downloads hits for the query, dedupes and removes stale query downloads", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pixelgifs-"));
    fs.writeFileSync(path.join(dir, "handpicked.gif"), "hand");
    fs.writeFileSync(path.join(dir, "giphy-oldquery-stale.gif"), "stale");
    fs.writeFileSync(path.join(dir, "giphy-pixel-art-abc123.gif"), "existing"); // dedupe: stays

    const searches: string[] = [];
    const downloads: string[] = [];
    const deps: GiphyDeps = {
      search: async (_apiKey, query, limit) => {
        searches.push(`${query}:${limit}`);
        return [
          { id: "abc123", url: "https://media.giphy.com/media/abc123/fixed_width_small.gif" },
          { id: "def456", url: "https://media.giphy.com/media/def456/fixed_width_small.gif" },
        ];
      },
      download: async (url) => {
        downloads.push(url);
        return Buffer.from("gif-" + url);
      },
    };

    await fillFolderFromGiphy(dir, { apiKey: "key", query: "Pixel Art!", limit: 12 }, deps);

    expect(searches).toEqual(["Pixel Art!:12"]);
    // abc123 existed: not re-downloaded, def456 was fetched
    expect(downloads).toEqual(["https://media.giphy.com/media/def456/fixed_width_small.gif"]);
    const files = fs.readdirSync(dir).sort();
    expect(files).toEqual([
      "giphy-pixel-art-abc123.gif",
      "giphy-pixel-art-def456.gif",
      "handpicked.gif",
    ]);
    expect(fs.readFileSync(path.join(dir, "handpicked.gif")).toString()).toBe("hand");
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("keeps the folder untouched when the search fails", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pixelgifs-"));
    fs.writeFileSync(path.join(dir, "handpicked.gif"), "hand");
    await fillFolderFromGiphy(
      dir,
      { apiKey: "key", query: "cats" },
      { search: async () => { throw new Error("api down"); } }
    );
    expect(fs.readdirSync(dir)).toEqual(["handpicked.gif"]);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe("PixelGifsModule", () => {
  it("plays the gif frames at their delays and cycles after 10 s", () => {
    const redThenBlue = gif([
      { color: 0xff0000, ms: 100 },
      { color: 0x0000ff, ms: 100 },
    ]);
    const green = gif([{ color: 0x00ff00, ms: 100 }]);
    const module = new PixelGifsModule("/unused", font, { gifs: [redThenBlue, green] });
    const renderer = new MemoryRenderer();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(0);
      module.draw(renderer, area);
      expect(renderer.pixel(area.x, area.y)).toBe(0xff0000);
      expect(module.preferredFrameMs()).toBe(100);

      vi.setSystemTime(100); // first frame delay elapsed
      module.draw(renderer, area);
      expect(renderer.pixel(area.x, area.y)).toBe(0x0000ff);

      vi.setSystemTime(150); // still within the blue frame
      module.draw(renderer, area);
      expect(renderer.pixel(area.x, area.y)).toBe(0x0000ff);

      // blue frame over, loop restarts at red within the same gif
      vi.setSystemTime(200);
      module.draw(renderer, area);
      expect(renderer.pixel(area.x, area.y)).toBe(0xff0000);

      // 10 s wall clock: next gif, first frame
      vi.setSystemTime(10000);
      module.draw(renderer, area);
      expect(renderer.pixel(area.x, area.y)).toBe(0x00ff00);
    } finally {
      vi.useRealTimers();
    }
  });

  it("requests a still gif at the cheap hold rate", () => {
    const still = gif([{ color: 0xffffff, ms: 20 }]);
    const module = new PixelGifsModule("/unused", font, { gifs: [still] });
    const renderer = new MemoryRenderer();
    module.draw(renderer, area);
    expect(module.preferredFrameMs()).toBe(1000);
  });

  it("skips transparent pixels", () => {
    const half = gif([{ color: 0xff0000, ms: 100 }]);
    half.frames[0][0][0].a = 0;
    const module = new PixelGifsModule("/unused", font, { gifs: [half] });
    const renderer = new MemoryRenderer();
    module.draw(renderer, area);
    expect(renderer.pixel(area.x, area.y)).toBe(0);
  });

  it("loads, decodes and plays real gifs from a folder, skipping broken ones", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pixelgifs-"));
    fs.writeFileSync(path.join(dir, "valid.gif"), twoFrameGifBytes());
    fs.writeFileSync(path.join(dir, "broken.gif"), Buffer.from("not a gif"));
    fs.writeFileSync(path.join(dir, "ignore.txt"), Buffer.from("nope"));

    const module = new PixelGifsModule(dir, font);
    await module.load(area.width, area.height);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area);
    // the 2x2 gif is contained into 82x82, centered in the 186-wide area:
    // the drawn strip starts at x=52, the columns left of it are letterbox
    expect(module["gifs"]).toHaveLength(1);
    expect(renderer.pixel(area.x + 52, area.y)).toBe(0xff0000);
    expect(renderer.pixel(area.x, area.y)).toBe(0);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("goes dark when the folder holds no valid gif", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pixelgifs-"));
    const module = new PixelGifsModule(dir, font);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area); // triggers the async load
    await vi.waitFor(() => {
      expect(module["loadError"]).toContain("No GIFs found");
    });
    renderer.clear?.();
    module.draw(renderer, area);
    // load failed: the module keeps the panel dark
    expect(module["loadError"]).not.toBeNull();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
