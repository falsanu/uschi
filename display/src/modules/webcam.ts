import axios from "axios";
import * as jpeg from "jpeg-js";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";

/**
 * Webcam (issue #64): the Snapmaker U1's built-in camera, live on the
 * full panel. The printer serves no MJPEG stream, only a static JPEG
 * that its camera rewrites every ~3 s while the monitor runs - so the
 * module polls that snapshot, decodes it in pure JS (no native deps on
 * the Pi) and scales it crop-to-fill onto 192x128.
 *
 * The camera sleeps until `camera.start_monitor` arrives over the
 * Moonraker websocket: every start() (route entry) wakes it, and a
 * stale frame wakes it again, at most once per WAKE_COOLDOWN_MS. It is
 * never stopped (the monitor dies on its own).
 *
 * Guarded like every fetcher (ADR-0001 / #17): a failed poll keeps the
 * last frame and retries with backoff, it can never kill the display
 * child. A frame older than STALE_MS shows the "Kamera aus" placeholder
 * instead - an hour-old print bed must never look live.
 */

export const POLL_MS = 3 * 1000; // the source writes ~1 frame / 3 s
export const MAX_BACKOFF_MS = 30 * 1000;
export const STALE_MS = 30 * 1000;
export const WAKE_COOLDOWN_MS = 60 * 1000;

/** One fetched snapshot: the JPEG bytes and the server's mtime, if sent. */
export interface Snapshot {
  jpeg: Buffer;
  lastModified: number | null;
}

/** The printer endpoints the module needs; injectable for tests. */
export interface WebcamClient {
  /** The snapshot URL: WEBCAM_URL or Moonraker's webcams list. */
  snapshotUrl(): Promise<string>;
  snapshot(url: string): Promise<Snapshot>;
  /** Sends camera.start_monitor over the Moonraker websocket. */
  wake(): Promise<void>;
}

/** A decoded frame, already scaled to the panel: row-major 0xRRGGBB. */
export interface Frame {
  width: number;
  height: number;
  colors: Uint32Array;
}

export type FrameDecoder = (jpeg: Buffer, width: number, height: number) => Frame;

/** Moonraker client: HTTP for discovery + snapshot, a short-lived
 * websocket for the wake call. */
export class MoonrakerWebcamClient implements WebcamClient {
  constructor(
    private baseUrl: string,
    private apiKey?: string,
    private overrideUrl?: string
  ) {}

  private headers(): Record<string, string> {
    return this.apiKey ? { "X-Api-Key": this.apiKey } : {};
  }

  async snapshotUrl(): Promise<string> {
    if (this.overrideUrl) {
      return this.overrideUrl;
    }
    const response = await axios.get(`${this.baseUrl}/server/webcams/list`, {
      headers: this.headers(),
      timeout: 5000,
    });
    const webcams: Array<{ enabled?: boolean; snapshot_url?: string }> =
      response.data?.result?.webcams ?? [];
    const cam = webcams.find((w) => w.enabled !== false && w.snapshot_url);
    if (!cam?.snapshot_url) {
      throw new Error("no webcam with a snapshot_url in Moonraker");
    }
    // Moonraker may hand out a path relative to the printer's web UI
    return new URL(cam.snapshot_url, this.baseUrl).toString();
  }

  async snapshot(url: string): Promise<Snapshot> {
    const response = await axios.get(url, {
      responseType: "arraybuffer",
      headers: this.headers(),
      timeout: 5000,
    });
    const header = response.headers?.["last-modified"];
    const parsed = typeof header === "string" ? Date.parse(header) : NaN;
    return {
      jpeg: Buffer.from(response.data),
      lastModified: Number.isNaN(parsed) ? null : parsed,
    };
  }

  /** Opens ws://<host>/websocket, sends start_monitor, closes on the
   * reply (or after 5 s). Resolves on success, rejects otherwise. */
  wake(): Promise<void> {
    const wsUrl = new URL("/websocket", this.baseUrl);
    wsUrl.protocol = wsUrl.protocol === "https:" ? "wss:" : "ws:";
    if (this.apiKey) {
      wsUrl.searchParams.set("token", this.apiKey);
    }
    return new Promise<void>((resolve, reject) => {
      const id = Date.now();
      let settled = false;
      const ws = new WebSocket(wsUrl.toString());
      const finish = (error?: Error) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        try {
          ws.close();
        } catch {
          // already closed
        }
        error ? reject(error) : resolve();
      };
      const timer = setTimeout(() => finish(new Error("start_monitor timed out")), 5000);
      ws.addEventListener("open", () => {
        ws.send(
          JSON.stringify({
            jsonrpc: "2.0",
            method: "camera.start_monitor",
            params: { domain: "lan", interval: 0 },
            id,
          })
        );
      });
      ws.addEventListener("message", (event) => {
        try {
          const message = JSON.parse(String(event.data));
          if (message?.id !== id) {
            return; // a notification (e.g. notify_camera_status_change)
          }
          finish(message.error ? new Error(JSON.stringify(message.error)) : undefined);
        } catch {
          // not JSON: ignore
        }
      });
      ws.addEventListener("error", () => finish(new Error("websocket error")));
      ws.addEventListener("close", () => finish(new Error("websocket closed before reply")));
    });
  }
}

/**
 * Crop-to-fill: the largest centered source rectangle with the target's
 * aspect ratio, box-averaged down to width x height.
 */
export function cropToFill(
  rgb: Uint8Array,
  srcWidth: number,
  srcHeight: number,
  channels: number,
  width: number,
  height: number
): Frame {
  const targetAspect = width / height;
  let cropW = srcWidth;
  let cropH = srcHeight;
  if (srcWidth / srcHeight > targetAspect) {
    cropW = Math.round(srcHeight * targetAspect);
  } else {
    cropH = Math.round(srcWidth / targetAspect);
  }
  const offX = Math.floor((srcWidth - cropW) / 2);
  const offY = Math.floor((srcHeight - cropH) / 2);
  const colors = new Uint32Array(width * height);
  for (let ty = 0; ty < height; ty++) {
    const y0 = offY + Math.floor((ty * cropH) / height);
    const y1 = Math.max(y0 + 1, offY + Math.floor(((ty + 1) * cropH) / height));
    for (let tx = 0; tx < width; tx++) {
      const x0 = offX + Math.floor((tx * cropW) / width);
      const x1 = Math.max(x0 + 1, offX + Math.floor(((tx + 1) * cropW) / width));
      let r = 0;
      let g = 0;
      let b = 0;
      for (let y = y0; y < y1; y++) {
        let i = (y * srcWidth + x0) * channels;
        for (let x = x0; x < x1; x++, i += channels) {
          r += rgb[i];
          g += rgb[i + 1];
          b += rgb[i + 2];
        }
      }
      const n = (y1 - y0) * (x1 - x0);
      colors[ty * width + tx] =
        (Math.round(r / n) << 16) | (Math.round(g / n) << 8) | Math.round(b / n);
    }
  }
  return { width, height, colors };
}

/** The real decoder: jpeg-js (pure JS) + crop-to-fill. */
export function decodeJpeg(data: Buffer, width: number, height: number): Frame {
  const image = jpeg.decode(data, {
    useTArray: true,
    formatAsRGBA: false,
    maxResolutionInMP: 20,
    maxMemoryUsageInMB: 256,
  });
  const channels = image.data.length / (image.width * image.height);
  return cropToFill(image.data, image.width, image.height, channels, width, height);
}

const PANEL_WIDTH = 192;
const PANEL_HEIGHT = 128;

export class WebcamModule implements Module {
  readonly name = "webcam";
  /** The dispatcher grants the whole panel: no header, no footer. */
  readonly fullPanel = true;
  private client: WebcamClient;
  private decode: FrameDecoder;
  private now: () => number;
  private font: FontInstance;
  private url: string | null = null;
  private frame: Frame | null = null;
  private lastJpeg: Buffer | null = null;
  /** When the picture last changed (our clock), null = never seen live. */
  private freshAt: number | null = null;
  private lastWakeAt: number | null = null;
  private backoffMs = POLL_MS;
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    font: FontInstance,
    client: WebcamClient,
    options: { decode?: FrameDecoder; now?: () => number } = {}
  ) {
    this.font = font;
    this.client = client;
    this.decode = options.decode ?? decodeJpeg;
    this.now = options.now ?? Date.now;
  }

  async start(): Promise<void> {
    this.stop();
    this.running = true;
    this.backoffMs = POLL_MS;
    // every route entry wakes the camera fresh, cooldown or not
    this.wake(true);
    await this.poll();
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /** True while the shown frame is younger than STALE_MS. */
  live(): boolean {
    return this.frame !== null && this.freshAt !== null && this.now() - this.freshAt <= STALE_MS;
  }

  /** Fire-and-forget start_monitor; forced on route entry, otherwise
   * at most once per WAKE_COOLDOWN_MS. */
  private wake(force: boolean): void {
    const now = this.now();
    if (!force && this.lastWakeAt !== null && now - this.lastWakeAt < WAKE_COOLDOWN_MS) {
      return;
    }
    this.lastWakeAt = now;
    this.client.wake().catch((error: any) => {
      console.error("[Webcam] start_monitor failed:", error?.message ?? error);
    });
  }

  /** One poll, then schedules the next: POLL_MS on success, doubling
   * backoff (capped) on failure. Never throws. */
  async poll(): Promise<void> {
    try {
      if (!this.url) {
        this.url = await this.client.snapshotUrl();
      }
      const snapshot = await this.client.snapshot(this.url);
      this.accept(snapshot);
      this.backoffMs = POLL_MS;
    } catch (error: any) {
      console.error("[Webcam] poll failed, keeping last frame:", error?.message ?? error);
      this.url = null; // rediscover next time: the printer may have rebooted
      this.backoffMs = Math.min(MAX_BACKOFF_MS, this.backoffMs * 2);
    }
    if (!this.live()) {
      this.wake(false);
    }
    this.schedule();
  }

  private accept(snapshot: Snapshot): void {
    const now = this.now();
    const changed = !this.lastJpeg || !this.lastJpeg.equals(snapshot.jpeg);
    if (!changed) {
      return; // same bytes: the camera did not write a new frame
    }
    if (this.lastJpeg) {
      // a new picture appeared since the last poll: live right now
      this.freshAt = now;
    } else if (snapshot.lastModified !== null && now - snapshot.lastModified <= STALE_MS) {
      // first frame after route entry: trust the server's mtime
      this.freshAt = snapshot.lastModified;
    }
    this.lastJpeg = snapshot.jpeg;
    this.frame = this.decode(snapshot.jpeg, PANEL_WIDTH, PANEL_HEIGHT);
  }

  private schedule(): void {
    if (!this.running) {
      return;
    }
    if (this.timer) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => void this.poll(), this.backoffMs);
  }

  /** The current retry delay, for tests. */
  nextPollMs(): number {
    return this.backoffMs;
  }

  draw(renderer: Renderer, area: DrawArea): void {
    if (!this.live() || !this.frame) {
      this.drawPlaceholder(renderer, area);
      return;
    }
    const frame = this.frame;
    // center the frame if the area is not exactly the panel
    const ox = area.x + Math.floor((area.width - frame.width) / 2);
    const oy = area.y + Math.floor((area.height - frame.height) / 2);
    let last = -1;
    for (let y = 0; y < frame.height; y++) {
      for (let x = 0; x < frame.width; x++) {
        const color = frame.colors[y * frame.width + x];
        if (color === 0) {
          continue; // black is the cleared background
        }
        if (color !== last) {
          renderer.fgColor(color);
          last = color;
        }
        renderer.setPixel(ox + x, oy + y);
      }
    }
  }

  /** A small pixel camera + "Kamera aus", centered. */
  private drawPlaceholder(renderer: Renderer, area: DrawArea): void {
    const label = "Kamera aus";
    const iconW = 24;
    const iconH = 16;
    const gap = 6;
    const textH = this.font.height();
    const blockH = iconH + gap + textH;
    const cx = area.x + Math.floor(area.width / 2);
    const top = area.y + Math.floor((area.height - blockH) / 2);
    const ix = cx - Math.floor(iconW / 2);
    const iy = top;
    renderer.fgColor(0x808080);
    // body, viewfinder bump, lens
    renderer.drawRect(ix, iy + 3, iconW, iconH - 3);
    renderer.drawRect(ix + 3, iy, 7, 4);
    renderer.drawCircle(ix + Math.floor(iconW / 2), iy + 3 + Math.floor((iconH - 3) / 2), 4);
    const textW = this.font.stringWidth(label);
    renderer.font(this.font).drawText(label, cx - Math.floor(textW / 2), iy + iconH + gap);
  }
}
