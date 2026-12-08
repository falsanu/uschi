import * as fs from "fs/promises";
import * as path from "path";
import axios from "axios";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";
import { ImageToIcon } from "@uschi/shared";

/**
 * Fluidd: 3D printer status of the Snapmaker U1 (Klipper via Moonraker).
 * Replaces the old OctoPrint module. Plain HTTP polling every 15 s - no
 * websocket, no login; an optional API key goes into the X-Api-Key
 * header. Guarded like the other fetchers: a failed poll keeps the last
 * data and retries, it can never kill the display child (ADR-0001 / #17).
 */

const POLL_MS = 15 * 1000;
const THUMB_SIZE = 60; // square thumbnail, fits the ~82px content height
const LINE = 10; // line pitch for the 5x8 text font
const BAR_HEIGHT = 7;
const BAR_GAP = 2; // extra pixels between the progress bar and the line below
const SCROLL_MS = 1000; // one filename character per second of wall clock

export type Pixel = { r: number; g: number; b: number; a: number };

export interface PrintStats {
  state?: string;
  filename?: string;
  print_duration?: number;
  total_duration?: number;
  info?: { current_layer?: number; total_layer?: number };
}

export interface StatusResponse {
  result?: {
    status?: {
      print_stats?: PrintStats;
      display_status?: { progress?: number };
    };
  };
}

export interface FileMetadata {
  result?: {
    estimated_time?: number;
    thumbnails?: Array<{ width?: number; height?: number; relative_path?: string }>;
  };
}

/** The Moonraker endpoints the module (and the status footer, #57) needs;
 * injectable for tests. */
export interface FluiddClient {
  serverInfo(): Promise<{ result?: { klippy_state?: string } }>;
  queryStatus(): Promise<StatusResponse>;
  metadata(filename: string): Promise<FileMetadata | null>;
  thumbnail(relativePath: string): Promise<Buffer>;
}

/** Plain HTTP Moonraker client; also used by the status footer (#57),
 * which needs printer status while the fluidd module is not running. */
export class MoonrakerClient implements FluiddClient {
  constructor(private baseUrl: string, private apiKey?: string) {}

  private headers(): Record<string, string> {
    return this.apiKey ? { "X-Api-Key": this.apiKey } : {};
  }

  async serverInfo(): Promise<{ result?: { klippy_state?: string } }> {
    const response = await axios.get(`${this.baseUrl}/server/info`, { headers: this.headers() });
    return response.data;
  }

  async queryStatus(): Promise<StatusResponse> {
    const response = await axios.post(
      `${this.baseUrl}/printer/objects/query`,
      { objects: { print_stats: null, display_status: null } },
      { headers: this.headers() }
    );
    return response.data as StatusResponse;
  }

  /** null when the file is unknown to Moonraker: text-only, never fatal. */
  async metadata(filename: string): Promise<FileMetadata | null> {
    try {
      const response = await axios.get(`${this.baseUrl}/server/files/metadata`, {
        params: { filename },
        headers: this.headers(),
      });
      return response.data as FileMetadata;
    } catch {
      return null;
    }
  }

  async thumbnail(relativePath: string): Promise<Buffer> {
    const encoded = relativePath.split("/").map(encodeURIComponent).join("/");
    const response = await axios.get(`${this.baseUrl}/server/files/gcodes/${encoded}`, {
      responseType: "arraybuffer",
      headers: this.headers(),
    });
    return Buffer.from(response.data);
  }
}

/** Seconds as HH:MM (hours:minutes), floored and clamped at zero. */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export class FluiddModule implements Module {
  readonly name = "fluidd";
  private font: FontInstance;
  private client: FluiddClient;
  private thumbnailLoader: (buffer: Buffer) => Promise<Pixel[][]>;
  private cachePath: string;
  private connected = false;
  private klippyError = false;
  private state = "standby";
  private filename = "";
  private progress = 0;
  private printDuration = 0;
  private totalDuration = 0;
  private layer: { current_layer?: number; total_layer?: number } = {};
  /**
   * Slicer total time for the current file, from the file metadata.
   * NOT total_duration: in Moonraker both durations are elapsed counters,
   * so total_duration - print_duration is accumulated non-printing time
   * (heat-up, pauses), never the remaining time.
   */
  private estimatedTime: number | null = null;
  private thumbnailPixels: Pixel[][] = [];
  private thumbnailFile = "";
  private scrollFrame = 0;
  private lastScrollAt: number | null = null;
  private updater: NodeJS.Timeout | null = null;

  constructor(
    baseUrl: string,
    apiKey: string | undefined,
    font: FontInstance,
    client?: FluiddClient,
    thumbnailLoader?: (buffer: Buffer) => Promise<Pixel[][]>,
    cachePath?: string
  ) {
    this.font = font;
    this.client = client ?? new MoonrakerClient(baseUrl, apiKey);
    this.cachePath =
      cachePath ?? path.resolve(import.meta.dirname, "..", "..", "data", "fluidd-thumbnail.png");
    this.thumbnailLoader = thumbnailLoader ?? ((buffer) => this.renderThumbnail(buffer));
  }

  /** Cache the downloaded thumbnail on disk and render it via ImageToIcon. */
  private async renderThumbnail(buffer: Buffer): Promise<Pixel[][]> {
    await fs.writeFile(this.cachePath, buffer);
    const icon = new ImageToIcon({
      pathToImage: this.cachePath,
      targetWidth: THUMB_SIZE,
      targetHeight: THUMB_SIZE,
    });
    return (await icon.getPixelArrayAsync()) as Pixel[][];
  }

  async start(): Promise<void> {
    await this.poll();
    // idempotent: a second start() replaces the old interval
    if (this.updater) {
      clearInterval(this.updater);
    }
    this.updater = setInterval(() => void this.poll(), POLL_MS);
  }

  stop(): void {
    if (this.updater) {
      clearInterval(this.updater);
      this.updater = null;
    }
  }

  /**
   * Connection and data are two separate guards: an unreachable Moonraker
   * shows "Fluidd offline" (and retries), while a failing status query
   * keeps the last data and stays connected.
   */
  private async poll(): Promise<void> {
    try {
      const info = await this.client.serverInfo();
      this.connected = true;
      this.klippyError = info.result?.klippy_state !== "ready";
    } catch (error: any) {
      this.connected = false;
      this.klippyError = false;
      return;
    }
    try {
      const status = await this.client.queryStatus();
      const printStats = status.result?.status?.print_stats ?? {};
      if (typeof printStats.state === "string") {
        this.state = printStats.state;
      }
      if (typeof printStats.filename === "string") {
        this.filename = printStats.filename;
      }
      this.progress = status.result?.status?.display_status?.progress ?? 0;
      this.printDuration = printStats.print_duration ?? 0;
      this.totalDuration = printStats.total_duration ?? 0;
      this.layer = printStats.info ?? {};
      if (this.filename && this.filename !== this.thumbnailFile) {
        await this.loadThumbnail(this.filename);
      }
    } catch (error: any) {
      console.error("[Fluidd] update failed, keeping last data:", error?.message ?? error);
    }
  }

  /** Loads the largest metadata thumbnail once per file; cached on disk. */
  private async loadThumbnail(filename: string): Promise<void> {
    // remember the file even on failure: no retry storm against a
    // printer that is off or has no thumbnails
    this.thumbnailFile = filename;
    this.thumbnailPixels = [];
    this.estimatedTime = null;
    try {
      const metadata = await this.client.metadata(filename);
      this.estimatedTime = metadata?.result?.estimated_time ?? null;
      const thumbs = metadata?.result?.thumbnails ?? [];
      const best = thumbs
        .filter((t) => t.relative_path)
        .sort(
          (a, b) => (b.width ?? 0) * (b.height ?? 0) - (a.width ?? 0) * (a.height ?? 0)
        )[0];
      if (!best?.relative_path) {
        return; // no thumbnail in the metadata: text-only
      }
      const buffer = await this.client.thumbnail(best.relative_path);
      this.thumbnailPixels = await this.thumbnailLoader(buffer);
    } catch (error: any) {
      console.error("[Fluidd] thumbnail failed, continuing text-only:", error?.message ?? error);
    }
  }

  draw(renderer: Renderer, area: DrawArea): void {
    renderer.font(this.font).fgColor(0xffffff);
    // vertically centered: the whole block (thumbnail + text) sits in the
    // middle of the content area instead of pinned to its top
    const showTime = this.timeText() !== null;
    const showLayer = this.layer.current_layer !== undefined;
    const followsBar = showTime || showLayer;
    const textHeight =
      LINE +
      (this.filename ? LINE : 0) +
      BAR_HEIGHT +
      (followsBar ? BAR_GAP : 0) +
      (showTime ? LINE : 0) +
      (showLayer ? LINE : 0);
    const contentHeight = this.thumbnailPixels.length
      ? Math.max(THUMB_SIZE, textHeight)
      : textHeight;
    const offsetY = area.y + Math.max(0, Math.floor((area.height - contentHeight) / 2));

    if (this.thumbnailPixels.length) {
      for (let x = 0; x < this.thumbnailPixels.length && x < area.width && x < THUMB_SIZE; x++) {
        const column = this.thumbnailPixels[x];
        for (let y = 0; y < column.length && y < area.height && y < THUMB_SIZE; y++) {
          const pixel = column[y];
          if (pixel.a < 128) {
            continue;
          }
          renderer
            .fgColor((pixel.r << 16) | (pixel.g << 8) | pixel.b)
            .setPixel(area.x + x, offsetY + y);
        }
      }
      renderer.fgColor(0xffffff);
    }
    const indent = this.thumbnailPixels.length ? THUMB_SIZE + 4 : 0;
    const x = area.x + indent;
    const maxWidth = area.width - indent;
    let y = offsetY;

    renderer.drawText(this.statusText(), x, y);
    y += LINE;

    if (this.filename) {
      this.drawScrolling(renderer, this.filename, x, y, maxWidth);
    }
    y += LINE;

    y += this.drawProgressBar(renderer, x, y, maxWidth);
    if (followsBar) {
      y += BAR_GAP;
    }

    if (showTime) {
      renderer.drawText(this.timeText() as string, x, y);
    }
    y += LINE;

    if (showLayer) {
      const total =
        this.layer.total_layer !== undefined ? `/${this.layer.total_layer}` : "";
      renderer.drawText(`Layer ${this.layer.current_layer}${total}`, x, y);
    }
  }

  private statusText(): string {
    if (!this.connected) {
      return "Fluidd offline";
    }
    if (this.klippyError) {
      return "Fehler";
    }
    switch (this.state) {
      case "printing":
        return "Druckt…";
      case "paused":
        return "Pausiert";
      case "complete":
        return `Fertig in ${formatDuration(this.totalDuration)}`;
      case "cancelled":
        return "Abgebrochen";
      case "error":
        return "Fehler";
      default:
        return "Bereit";
    }
  }

  /** Elapsed time plus the remaining estimate: slicer total from the
   * metadata, with a progress-based fallback; only while a job is active. */
  private timeText(): string | null {
    if (this.state !== "printing" && this.state !== "paused") {
      return null;
    }
    let remaining = 0;
    if (this.estimatedTime !== null) {
      remaining = Math.max(0, this.estimatedTime - this.printDuration);
    } else if (this.progress > 0) {
      remaining = Math.max(0, this.printDuration / this.progress - this.printDuration);
    }
    return `${formatDuration(this.printDuration)} / Rest ${formatDuration(remaining)}`;
  }

  /** Progress bar + percent; returns the consumed height. */
  private drawProgressBar(renderer: Renderer, x: number, y: number, maxWidth: number): number {
    const percent = Math.round(Math.min(1, Math.max(0, this.progress)) * 100);
    const label = `${percent} %`;
    const barWidth = Math.max(20, maxWidth - this.font.stringWidth(label) - 4);
    renderer.drawRect(x, y, barWidth, BAR_HEIGHT);
    const filled = Math.round((barWidth - 2) * Math.min(1, Math.max(0, this.progress)));
    for (let px = 1; px <= filled; px++) {
      for (let py = 1; py < BAR_HEIGHT - 1; py++) {
        renderer.setPixel(x + px, y + py);
      }
    }
    renderer.drawText(label, x + barWidth + 4, y);
    return BAR_HEIGHT;
  }

  /** Static when it fits, a wall-clock ticker (one char per second) when not. */
  private drawScrolling(renderer: Renderer, text: string, x: number, y: number, maxWidth: number): void {
    if (this.font.stringWidth(text) <= maxWidth) {
      renderer.drawText(text, x, y);
      return;
    }
    // one char per second of wall clock, independent of the frame rate
    const now = Date.now();
    if (this.lastScrollAt === null) {
      this.lastScrollAt = now;
    } else if (now - this.lastScrollAt >= SCROLL_MS) {
      this.scrollFrame++;
      this.lastScrollAt = now;
    }
    const pos = this.scrollFrame % (text.length + 8); // 8 blank chars as gap
    let visible = "";
    for (const ch of text.slice(pos)) {
      if (this.font.stringWidth(visible + ch) > maxWidth) {
        break;
      }
      visible += ch;
    }
    renderer.drawText(visible, x, y);
  }
}
