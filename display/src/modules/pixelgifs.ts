import * as fs from "fs/promises";
import * as path from "path";
import axios from "axios";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";
import { decodeGif } from "@uschi/shared";

/**
 * The pixel GIFs: plays every GIF in a folder, ten seconds each, the
 * animation looping within those ten seconds at the frame rate the GIF
 * itself declares (clamped to MIN_FRAME_MS by the decoder). The folder is
 * the only playback source; optionally the Giphy API fills it on start
 * (issue #27). Guards follow ADR-0001 / issue #17: a broken GIF or a dead
 * network can at worst darken the panel, never kill the display child.
 */

const HOLD_MS = 10000; // wall-clock hold per GIF, frame-rate independent
const DEFAULT_FRAME_MS = 100; // when no gif is loaded: the loading loop stays cheap

export type Pixel = { r: number; g: number; b: number; a: number };

export interface AnimatedGif {
  frames: Pixel[][][]; // [frame][x][y], contained into the draw area
  frameMs: number[]; // display duration per frame, already clamped
}

export interface GiphyConfig {
  apiKey: string;
  query: string;
  limit?: number;
}

/** Downloads land as giphy-<slug>-<id>.gif so a query switch can identify its own. */
export function slugForQuery(query: string): string {
  const slug = query.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug || "query";
}

export function filterGifFiles(files: string[]): string[] {
  return files.filter((file) => path.extname(file).toLowerCase() === ".gif");
}

export interface GiphyDeps {
  search?: (apiKey: string, query: string, limit: number) => Promise<{ id: string; url: string }[]>;
  download?: (url: string) => Promise<Buffer>;
  readdir?: (folder: string) => Promise<string[]>;
  writeFile?: (file: string, data: Buffer) => Promise<void>;
  unlink?: (file: string) => Promise<void>;
}

interface GiphyHit {
  id: string;
  url: string;
}

async function defaultGiphySearch(apiKey: string, query: string, limit: number): Promise<GiphyHit[]> {
  const response = await axios.get("https://api.giphy.com/v1/gifs/search", {
    params: { api_key: apiKey, q: query, limit, rating: "g" },
    timeout: 10000, // a dead Giphy must not stall the module load forever
  });
  const hits: GiphyHit[] = [];
  for (const item of response.data?.data ?? []) {
    // pick the smallest variant that still comfortably covers a 64px matrix
    const variant = item.images?.fixed_width_small ?? item.images?.fixed_width;
    if (variant?.url) {
      hits.push({ id: item.id, url: variant.url });
    }
  }
  return hits;
}

async function defaultDownload(url: string): Promise<Buffer> {
  const response = await axios.get(url, { responseType: "arraybuffer", timeout: 20000 });
  return Buffer.from(response.data);
}

/**
 * Fills the folder from Giphy: searches once, downloads the missing hits as
 * giphy-<slug>-<id>.gif (dedupe by id) and removes the downloads of any
 * other query. Never throws at the caller's playlist: one dead hit just
 * logs. Hand-picked GIFs (no giphy- prefix) are never touched.
 */
export async function fillFolderFromGiphy(
  folder: string,
  config: GiphyConfig,
  deps: GiphyDeps = {}
): Promise<void> {
  const search = deps.search ?? defaultGiphySearch;
  const download = deps.download ?? defaultDownload;
  const readdir = deps.readdir ?? ((dir: string) => fs.readdir(dir));
  const writeFile = deps.writeFile ?? ((file: string, data: Buffer) => fs.writeFile(file, data));
  const unlink = deps.unlink ?? ((file: string) => fs.unlink(file));

  await fs.mkdir(folder, { recursive: true });
  const slug = slugForQuery(config.query);
  const ownPrefix = `giphy-${slug}-`;
  const limit = config.limit ?? 12;

  let hits: GiphyHit[];
  try {
    hits = await search(config.apiKey, config.query, limit);
  } catch (error: any) {
    // a failed search keeps the local bestand: the folder stays as-is
    console.error(`[pixelgifs] giphy search failed: ${error?.message ?? error}`);
    return;
  }

  for (const file of await readdir(folder)) {
    const lower = file.toLowerCase();
    if (lower.startsWith("giphy-") && lower.endsWith(".gif") && !file.startsWith(ownPrefix)) {
      try {
        await unlink(path.join(folder, file));
        console.log(`[pixelgifs] removed stale download: ${file}`);
      } catch (error: any) {
        console.error(`[pixelgifs] could not remove ${file}: ${error?.message ?? error}`);
      }
    }
  }

  for (const hit of hits) {
    const file = path.join(folder, `${ownPrefix}${hit.id}.gif`);
    try {
      await fs.access(file);
      continue; // already downloaded for this query: dedupe per gif id
    } catch {
      // not present: download below
    }
    try {
      await writeFile(file, await download(hit.url));
    } catch (error: any) {
      console.error(`[pixelgifs] download failed for ${hit.id}: ${error?.message ?? error}`);
    }
  }
}

export interface PixelGifsOptions {
  giphy?: GiphyConfig;
  /** Preloaded gifs for tests: skips the folder load entirely. */
  gifs?: AnimatedGif[];
  deps?: GiphyDeps;
}

export class PixelGifsModule implements Module {
  readonly name = "pixelgifs";
  private folder: string;
  private loadingFont?: FontInstance;
  private giphy?: GiphyConfig;
  private deps?: GiphyDeps;
  private gifs: AnimatedGif[] = [];
  private index = 0;
  private frame = 0;
  private gifStartedAt: number | null = null;
  private frameStartedAt: number | null = null;
  private loading = false;
  private loadError: string | null = null;

  constructor(folder: string, loadingFont?: FontInstance, options: PixelGifsOptions = {}) {
    this.folder = folder;
    this.loadingFont = loadingFont;
    this.giphy = options.giphy;
    this.deps = options.deps;
    if (options.gifs) {
      this.gifs = options.gifs;
    }
  }

  async start(): Promise<void> {
    // gifs are loaded lazily on the first draw, when the renderer size
    // is known; the folder is (re)read per module start, which is how a
    // query switch from the frontend takes effect
  }

  /** Loads every gif up front: broken ones are skipped and logged. */
  async load(width: number, height: number): Promise<void> {
    if (this.giphy) {
      // guarded: on failure the local bestand plays on
      await fillFolderFromGiphy(this.folder, this.giphy, this.deps).catch((error: any) =>
        console.error(`[pixelgifs] giphy fill failed: ${error?.message ?? error}`)
      );
    }
    const files = filterGifFiles(await fs.readdir(this.folder));
    if (!files.length) {
      throw new Error(`No GIFs found in folder: ${this.folder}`);
    }
    const gifs: AnimatedGif[] = [];
    for (const file of files) {
      try {
        const decoded = decodeGif(await fs.readFile(path.join(this.folder, file)), width, height);
        gifs.push(decoded);
      } catch (error: any) {
        console.error(`[pixelgifs] skipping ${file}: ${error?.message ?? error}`);
      }
    }
    if (!gifs.length) {
      throw new Error(`No valid GIFs in folder: ${this.folder}`);
    }
    this.gifs = gifs;
    this.loadError = null;
    this.index = 0;
    this.frame = 0;
    this.gifStartedAt = null;
    this.frameStartedAt = null;
  }

  /** The clock wakes when the current frame's delay has elapsed. */
  preferredFrameMs(): number {
    if (!this.gifs.length) {
      return DEFAULT_FRAME_MS;
    }
    const gif = this.gifs[this.index % this.gifs.length];
    if (gif.frames.length === 1) {
      return 1000; // a still gif has nothing to animate
    }
    return gif.frameMs[this.frame] ?? DEFAULT_FRAME_MS;
  }

  draw(renderer: Renderer, area: DrawArea): void {
    if (!this.gifs.length) {
      if (this.loadError !== null) {
        return; // loading failed; the panel stays dark and the error is logged
      }
      if (!this.loading) {
        this.loading = true;
        this.load(area.width, area.height)
          .catch((error) => {
            this.loadError = error instanceof Error ? error.message : String(error);
            console.error(`[pixelgifs] ${this.loadError}`);
          })
          .finally(() => {
            this.loading = false;
          });
      }
      if (this.loadingFont) {
        renderer
          .fgColor(0xffffff)
          .font(this.loadingFont)
          .drawText("loading gifs...", area.x + 4, area.y + 4);
      }
      return;
    }

    const now = Date.now();
    if (this.gifStartedAt === null) {
      this.gifStartedAt = now;
      this.frameStartedAt = now;
      this.frame = 0;
    }
    // wall-clock hold: ten seconds per gif, then the next one (see RotationModule)
    if (now - this.gifStartedAt >= HOLD_MS) {
      this.index = (this.index + 1) % this.gifs.length;
      this.frame = 0;
      this.gifStartedAt = now;
      this.frameStartedAt = now;
    }
    const gif = this.gifs[this.index % this.gifs.length];
    if (this.frameStartedAt === null) {
      this.frameStartedAt = now;
    }
    // catch up on elapsed frame delays (bounded: each frame costs >= MIN_FRAME_MS)
    while (now - this.frameStartedAt >= (gif.frameMs[this.frame] ?? DEFAULT_FRAME_MS)) {
      this.frameStartedAt += gif.frameMs[this.frame] ?? DEFAULT_FRAME_MS;
      this.frame = (this.frame + 1) % gif.frames.length;
    }
    if (!gif.frames.length) {
      return; // defensive: a gif without frames cannot be drawn
    }
    this.drawFrame(renderer, area, gif.frames[this.frame % gif.frames.length]);
  }

  private drawFrame(renderer: Renderer, area: DrawArea, frame: Pixel[][]): void {
    for (let x = 0; x < frame.length && x < area.width; x++) {
      const column = frame[x];
      for (let y = 0; y < column.length && y < area.height; y++) {
        const pixel = column[y];
        if (pixel.a < 128) {
          continue; // letterbox and transparent gif pixels
        }
        renderer
          .fgColor((pixel.r << 16) | (pixel.g << 8) | pixel.b)
          .setPixel(area.x + x, area.y + y);
      }
    }
  }
}
