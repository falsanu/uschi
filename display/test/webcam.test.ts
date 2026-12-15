import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import * as jpeg from "jpeg-js";
import {
  WebcamModule,
  WebcamClient,
  Snapshot,
  Frame,
  cropToFill,
  decodeJpeg,
  POLL_MS,
  MAX_BACKOFF_MS,
  STALE_MS,
  WAKE_COOLDOWN_MS,
} from "../src/modules/webcam";

const font = { stringWidth: (t: string) => t.length * 5, height: () => 8 };
const panel = { x: 0, y: 0, width: 192, height: 128 };

/** Injectable fake printer: every snapshot call returns `jpeg`. */
class FakeClient implements WebcamClient {
  jpeg = Buffer.from("frame-1");
  lastModified: number | null = null;
  offline = false;
  discoveries = 0;
  snapshots = 0;
  wakes = 0;

  async snapshotUrl() {
    this.discoveries++;
    if (this.offline) {
      throw new Error("connection refused");
    }
    return "http://printer/server/files/camera/monitor.jpg";
  }

  async snapshot(): Promise<Snapshot> {
    this.snapshots++;
    if (this.offline) {
      throw new Error("connection refused");
    }
    return { jpeg: this.jpeg, lastModified: this.lastModified };
  }

  async wake() {
    this.wakes++;
  }
}

/** A solid red frame: no real JPEG decoding in the module tests. */
const solid = (color = 0xff0000) => (_: Buffer, width: number, height: number): Frame => ({
  width,
  height,
  colors: new Uint32Array(width * height).fill(color),
});

function setup(client = new FakeClient()) {
  let now = 1_000_000;
  const module = new WebcamModule(font, client, { decode: solid(), now: () => now });
  return {
    client,
    module,
    advance: (ms: number) => {
      now += ms;
    },
    now: () => now,
  };
}

describe("WebcamModule", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is a full-panel module named webcam", () => {
    const { module } = setup();
    expect(module.name).toBe("webcam");
    expect(module.fullPanel).toBe(true);
  });

  it("wakes the camera on every route entry, even within the cooldown", async () => {
    const { module, client } = setup();
    await module.start();
    module.stop();
    await module.start();
    module.stop();
    expect(client.wakes).toBeGreaterThanOrEqual(2);
  });

  it("shows the placeholder until a fresh frame arrives", async () => {
    const { module, client, advance } = setup();
    client.lastModified = null; // first frame of unknown age
    await module.start();
    module.stop();
    const renderer = new MemoryRenderer();
    module.draw(renderer, panel);
    expect(renderer.textOps.map((op) => op.text)).toContain("Kamera aus");

    client.jpeg = Buffer.from("frame-2"); // the camera wrote a new frame
    advance(POLL_MS);
    await module.poll();
    module.stop();
    const live = new MemoryRenderer();
    module.draw(live, panel);
    expect(live.textOps).toHaveLength(0);
    expect(live.pixel(0, 0)).toBe(0xff0000);
    expect(live.pixel(191, 127)).toBe(0xff0000);
  });

  it("trusts a recent Last-Modified on the first frame", async () => {
    const { module, client, now } = setup();
    client.lastModified = now() - 2000;
    await module.start();
    module.stop();
    expect(module.live()).toBe(true);
  });

  it("an old Last-Modified on the first frame stays the placeholder", async () => {
    const { module, client, now } = setup();
    client.lastModified = now() - 75 * 60 * 1000; // measured: 75 min stale
    await module.start();
    module.stop();
    expect(module.live()).toBe(false);
  });

  it("goes stale when the bytes stop changing for STALE_MS", async () => {
    const { module, client, now, advance } = setup();
    client.lastModified = now();
    await module.start();
    expect(module.live()).toBe(true);
    advance(STALE_MS + 1);
    await module.poll(); // same bytes again
    module.stop();
    expect(module.live()).toBe(false);
    const renderer = new MemoryRenderer();
    module.draw(renderer, panel);
    expect(renderer.textOps.map((op) => op.text)).toContain("Kamera aus");
  });

  it("re-wakes a stale camera at most once per cooldown", async () => {
    const { module, client, advance } = setup();
    client.lastModified = null; // never live
    await module.start(); // forced wake: 1
    expect(client.wakes).toBe(1);
    advance(POLL_MS);
    await module.poll(); // within cooldown: no wake
    expect(client.wakes).toBe(1);
    advance(WAKE_COOLDOWN_MS);
    await module.poll(); // cooldown over, still stale: wake 2
    expect(client.wakes).toBe(2);
    advance(POLL_MS);
    await module.poll();
    module.stop();
    expect(client.wakes).toBe(2);
  });

  it("does not wake while the picture is live", async () => {
    const { module, client, now, advance } = setup();
    client.lastModified = now();
    await module.start();
    for (let i = 1; i <= 30; i++) {
      advance(POLL_MS);
      client.jpeg = Buffer.from(`frame-${i + 1}`);
      await module.poll();
    }
    module.stop();
    expect(client.wakes).toBe(1); // only the route entry
    expect(module.live()).toBe(true);
  });

  it("a dead printer never throws, keeps the last frame and backs off", async () => {
    const { module, client, now, advance } = setup();
    client.lastModified = now();
    await module.start();
    expect(module.live()).toBe(true);
    client.offline = true;
    await expect(module.poll()).resolves.toBeUndefined();
    expect(module.nextPollMs()).toBe(POLL_MS * 2);
    await module.poll();
    expect(module.nextPollMs()).toBe(POLL_MS * 4);
    for (let i = 0; i < 10; i++) {
      await module.poll();
    }
    expect(module.nextPollMs()).toBe(MAX_BACKOFF_MS);
    // still within STALE_MS of the last fresh frame: the frame stays
    advance(1000);
    expect(module.live()).toBe(true);
    // the printer is back: rediscovered, normal cadence
    client.offline = false;
    const discoveries = client.discoveries;
    await module.poll();
    module.stop();
    expect(client.discoveries).toBe(discoveries + 1);
    expect(module.nextPollMs()).toBe(POLL_MS);
  });

  it("a failing wake is logged, never thrown", async () => {
    const client = new FakeClient();
    client.wake = async () => {
      throw new Error("websocket error");
    };
    const { module } = setup(client);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(module.start()).resolves.toBeUndefined();
    module.stop();
    await Promise.resolve();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("polls on a timer at the source cadence while running, not after stop", async () => {
    vi.useFakeTimers();
    const { module, client } = setup();
    await module.start();
    expect(client.snapshots).toBe(1);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(client.snapshots).toBe(2);
    module.stop();
    await vi.advanceTimersByTimeAsync(POLL_MS * 5);
    expect(client.snapshots).toBe(2);
  });
});

describe("cropToFill", () => {
  it("crops a 16:9 source to 3:2 by dropping the sides", () => {
    // 16x9 source: left 2 columns blue, right 2 columns green, rest red
    const w = 16;
    const h = 9;
    const rgb = new Uint8Array(w * h * 3);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 3;
        if (x < 2) rgb[i + 2] = 255;
        else if (x >= w - 2) rgb[i + 1] = 255;
        else rgb[i] = 255;
      }
    }
    // 3:2 of a 9 px high source = 13.5 -> 14 px wide, centered: x 1..14
    const frame = cropToFill(rgb, w, h, 3, 6, 4);
    expect(frame.width).toBe(6);
    expect(frame.height).toBe(4);
    // the middle is pure red, the crop removed most of the side bars
    expect(frame.colors[1 * 6 + 3]).toBe(0xff0000);
    expect(frame.colors[2 * 6 + 2]).toBe(0xff0000);
  });

  it("crops a 4:3 source top and bottom", () => {
    // 4x3 source, top row white, rest black; target 3:2
    const w = 40;
    const h = 30;
    const rgb = new Uint8Array(w * h * 3);
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < 3; c++) rgb[x * 3 + c] = 255; // row 0 only
    }
    const frame = cropToFill(rgb, w, h, 3, 3, 2);
    // 40 wide at 3:2 -> 27 rows, offset 1: the white top row is cropped
    expect(Array.from(frame.colors)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it("decodes a real JPEG to the panel size", () => {
    const w = 64;
    const h = 36;
    const data = Buffer.alloc(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      data[i * 4] = 200; // red
      data[i * 4 + 3] = 255;
    }
    const encoded = jpeg.encode({ width: w, height: h, data }, 95);
    const frame = decodeJpeg(encoded.data, 192, 128);
    expect(frame.colors.length).toBe(192 * 128);
    const center = frame.colors[64 * 192 + 96];
    expect((center >> 16) & 0xff).toBeGreaterThan(180);
    expect((center >> 8) & 0xff).toBeLessThan(30);
  });
});
