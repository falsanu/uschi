import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import {
  FluiddModule,
  FluiddClient,
  Pixel,
  StatusResponse,
  formatDuration,
} from "../src/modules/fluidd";

const font = { stringWidth: (t: string) => t.length * 5, height: () => 8 };
const area = { x: 3, y: 27, width: 186, height: 82 };

/** Injectable fake Moonraker: everything is settable per test. */
class FakeClient implements FluiddClient {
  offline = false;
  klippyState = "ready";
  status: StatusResponse | Error = printingStatus();
  metadataResponse: any = { result: { thumbnails: [] } };
  thumbnailError = false;
  thumbnailCalls: string[] = [];

  async serverInfo() {
    if (this.offline) {
      throw new Error("connection refused");
    }
    return { result: { klippy_state: this.klippyState } };
  }

  async queryStatus(): Promise<StatusResponse> {
    if (this.status instanceof Error) {
      throw this.status;
    }
    return this.status;
  }

  async metadata() {
    return this.metadataResponse;
  }

  async thumbnail(relativePath: string): Promise<Buffer> {
    this.thumbnailCalls.push(relativePath);
    if (this.thumbnailError) {
      throw new Error("404");
    }
    return Buffer.from("fake png");
  }
}

function printingStatus(overrides: Record<string, unknown> = {}): StatusResponse {
  return {
    result: {
      status: {
        print_stats: {
          state: "printing",
          filename: "test.gcode",
          print_duration: 600,
          total_duration: 2400,
          info: { current_layer: 3, total_layer: 150 },
        },
        display_status: { progress: 0.25 },
      },
    },
    ...overrides,
  } as StatusResponse;
}

const fakeThumbnail: Pixel[][] = [
  [
    { r: 255, g: 0, b: 0, a: 255 },
    { r: 0, g: 255, b: 0, a: 255 },
  ],
];

/** Builds a started module; every started module is stopped after its test. */
const started: FluiddModule[] = [];
async function startModule(client: FakeClient): Promise<FluiddModule> {
  const module = new FluiddModule(
    "http://printer:7125",
    undefined,
    font,
    client,
    async () => fakeThumbnail
  );
  await module.start();
  started.push(module);
  return module;
}

afterEach(() => {
  while (started.length) {
    started.pop()?.stop();
  }
});

describe("formatDuration", () => {
  it("formats seconds as HH:MM, floored and clamped at zero", () => {
    expect(formatDuration(0)).toBe("00:00");
    expect(formatDuration(65)).toBe("00:01");
    expect(formatDuration(3725)).toBe("01:02");
    expect(formatDuration(-5)).toBe("00:00");
  });
});

describe("FluiddModule", () => {
  it("draws a running print: status, file, percent, times, layer, thumbnail", async () => {
    const client = new FakeClient();
    client.metadataResponse = {
      result: {
        thumbnails: [
          { width: 96, height: 96, relative_path: "thumbs/small.png" },
          { width: 300, height: 300, relative_path: "thumbs/big.png" },
        ],
      },
    };
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);

    const drawn = renderer.textOps.map((op) => op.text);
    expect(drawn).toContain("Druckt…");
    expect(drawn).toContain("test.gcode");
    expect(drawn).toContain("25 %");
    expect(drawn).toContain("00:10 / Rest 00:30");
    expect(drawn).toContain("Layer 3/150");
    // the largest thumbnail was fetched and rendered, text moves right of it
    expect(client.thumbnailCalls).toEqual(["thumbs/big.png"]);
    expect(renderer.textOps[0].x).toBe(area.x + 64);
  });

  it("shows Pausiert while the print is paused", async () => {
    const client = new FakeClient();
    client.status = printingStatus();
    (client.status.result!.status!.print_stats as any).state = "paused";
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).toContain("Pausiert");
  });

  it("shows Fertig in HH:MM (total duration) after completion", async () => {
    const client = new FakeClient();
    client.status = printingStatus();
    const stats: any = client.status.result!.status!.print_stats;
    stats.state = "complete";
    stats.total_duration = 3725;
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).toContain("Fertig in 01:02");
    // no remaining-time line for a finished print
    expect(renderer.textOps.map((op) => op.text)).not.toContain("00:10 / Rest 00:30");
  });

  it("shows Bereit on standby and Fluidd offline when Moonraker is unreachable", async () => {
    const client = new FakeClient();
    client.status = printingStatus();
    (client.status.result!.status!.print_stats as any).state = "standby";
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps[0].text).toBe("Bereit");

    client.offline = true;
    await module.start(); // second poll hits the offline guard
    const offline = new MemoryRenderer();
    module.draw(offline, area as any);
    expect(offline.textOps[0].text).toBe("Fluidd offline");
  });

  it("centers the content vertically in the content area", async () => {
    // with thumbnail: 60px content in 82px area -> 11px offset
    const client = new FakeClient();
    client.metadataResponse = {
      result: { thumbnails: [{ width: 300, height: 300, relative_path: "thumbs/big.png" }] },
    };
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps[0].y).toBe(area.y + 11);

    // without thumbnail: 49px text block -> 16px offset
    const plainClient = new FakeClient();
    plainClient.metadataResponse = null;
    const plain = await startModule(plainClient);
    const plainRenderer = new MemoryRenderer();
    plain.draw(plainRenderer, area as any);
    expect(plainRenderer.textOps[0].y).toBe(area.y + 16);
  });

  it("computes the remaining time from the slicer estimate, not from elapsed counters", async () => {
    // regression: total_duration - print_duration is the accumulated
    // non-printing time (heat-up), NOT the remaining time; the slicer
    // estimate from the file metadata is the only real total
    const client = new FakeClient();
    client.status = printingStatus();
    const stats: any = client.status.result!.status!.print_stats;
    stats.print_duration = 4000; // 01:06 printed
    stats.total_duration = 4180; // ...plus 3 min heating
    client.metadataResponse = { result: { estimated_time: 7200 } }; // 02:00 slicer total
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).toContain("01:06 / Rest 00:53");
  });

  it("clamps the remaining time at zero when the print overruns the estimate", async () => {
    const client = new FakeClient();
    client.status = printingStatus();
    const stats: any = client.status.result!.status!.print_stats;
    stats.print_duration = 5000;
    stats.total_duration = 5100;
    client.metadataResponse = { result: { estimated_time: 4800 } };
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).toContain("01:23 / Rest 00:00");
  });

  it("shows Fehler when klippy is not ready or print_stats reports error", async () => {
    const client = new FakeClient();
    client.klippyState = "error";
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps[0].text).toBe("Fehler");

    client.klippyState = "ready";
    client.status = printingStatus();
    (client.status.result!.status!.print_stats as any).state = "error";
    await module.start();
    const errorRenderer = new MemoryRenderer();
    module.draw(errorRenderer, area as any);
    expect(errorRenderer.textOps[0].text).toBe("Fehler");
  });

  it("keeps the last data when a status query fails mid-print", async () => {
    const client = new FakeClient();
    const module = await startModule(client);
    client.status = new Error("printer busy");
    await module.start();
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps[0].text).toBe("Druckt…");
  });

  it("continues text-only when the metadata has no thumbnails", async () => {
    const client = new FakeClient();
    client.metadataResponse = null;
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(client.thumbnailCalls).toEqual([]);
    expect(renderer.textOps[0].text).toBe("Druckt…");
    // no thumbnail: no indent
    expect(renderer.textOps[0].x).toBe(area.x);
  });

  it("continues text-only when the thumbnail download fails", async () => {
    const client = new FakeClient();
    client.metadataResponse = {
      result: { thumbnails: [{ width: 300, height: 300, relative_path: "thumbs/gone.png" }] },
    };
    client.thumbnailError = true;
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    expect(() => module.draw(renderer, area as any)).not.toThrow();
    expect(renderer.textOps[0].text).toBe("Druckt…");
  });

  it("scrolls long filenames one char per second of wall clock", async () => {
    const client = new FakeClient();
    client.status = printingStatus();
    (client.status.result!.status!.print_stats as any).filename =
      "very-long-filename-that-does-not-fit-on-the-display.gcode";
    const module = await startModule(client);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const drawn = () => {
        const renderer = new MemoryRenderer();
        module.draw(renderer, area as any);
        return renderer.textOps.map((op) => op.text)[1];
      };
      vi.setSystemTime(0);
      const first = drawn();
      expect(first.length).toBeLessThanOrEqual(37); // 186px / 5px per char
      vi.setSystemTime(500);
      expect(drawn()).toBe(first); // no step yet
      vi.setSystemTime(1000);
      const second = drawn();
      expect(second).not.toBe(first); // one second: one char further
    } finally {
      vi.useRealTimers();
    }
  });
});
