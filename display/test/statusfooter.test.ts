import { afterEach, describe, expect, it, vi } from "vitest";
import { StatusFooterService, StatusSource } from "../src/modules/statusfooter";
import { FluiddClient, StatusResponse } from "../src/modules/fluidd";
import { WashingClient, WashingSnapshot } from "../src/modules/washing";

/** Injectable fake Moonraker: everything is settable per test. */
class FakeFluiddClient implements FluiddClient {
  offline = false;
  status: StatusResponse | Error = printingStatus();

  async serverInfo() {
    if (this.offline) {
      throw new Error("connection refused");
    }
    return { result: { klippy_state: "ready" } };
  }

  async queryStatus(): Promise<StatusResponse> {
    if (this.status instanceof Error) {
      throw this.status;
    }
    return this.status;
  }

  async metadata() {
    return null;
  }

  async thumbnail() {
    return Buffer.alloc(0);
  }
}

function printingStatus(overrides: Partial<{ state: string; filename: string }> = {}): StatusResponse {
  return {
    result: {
      status: {
        print_stats: {
          state: "printing",
          filename: "test.gcode",
          print_duration: 600,
          total_duration: 2400,
        },
        display_status: { progress: 0.25 },
      },
    },
    ...overrides,
  } as StatusResponse;
}

/** Injectable fake Home Connect, like washing.test.ts. */
class FakeWashingClient implements WashingClient {
  snap: WashingSnapshot | Error = washingSnapshot();
  listener: ((state: WashingSnapshot) => void) | null = null;
  closed = false;

  async snapshot(): Promise<WashingSnapshot> {
    if (this.snap instanceof Error) {
      throw this.snap;
    }
    return this.snap;
  }

  listen(onState: (state: WashingSnapshot) => void): void {
    this.listener = onState;
  }

  close(): void {
    this.closed = true;
  }

  emit(state: WashingSnapshot): void {
    this.listener?.(state);
  }
}

function washingSnapshot(overrides: Partial<WashingSnapshot> = {}): WashingSnapshot {
  return {
    cloudOnline: true,
    applianceOnline: true,
    operationState: "Run",
    programKey: "LaundryCare.Washer.Program.Cotton",
    progressPercent: 40,
    remainingSeconds: 42 * 60,
    ...overrides,
  };
}

const FEED = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<rss version="2.0"><channel>',
  "<item><title>Erste Schlagzeile</title></item>",
  "<item><title>Zweite Schlagzeile</title></item>",
  "</channel></rss>",
].join("\n");

/** Builds a started service; every started service is stopped after its test. */
const started: StatusFooterService[] = [];
async function startService(
  options: Partial<Parameters<typeof StatusFooterService.prototype.constructor>[0]> & {
    sources?: StatusSource[];
  }
): Promise<StatusFooterService> {
  const service = new StatusFooterService({
    sources: options.sources ?? ["fluidd", "washing"],
    ...options,
  } as any);
  await service.start();
  started.push(service);
  return service;
}

async function bandOf(service: StatusFooterService): Promise<string[]> {
  return (await service.band()).headlines;
}

afterEach(() => {
  while (started.length) {
    started.pop()?.stop();
  }
  vi.useRealTimers();
});

describe("StatusFooterService", () => {
  it("bands both active sources in configured order, without a source label", async () => {
    const fluidd = new FakeFluiddClient();
    const washing = new FakeWashingClient();
    const service = await startService({
      sources: ["washing", "fluidd"],
      fluiddClient: fluidd,
      washingClient: washing,
    });
    const band = await service.band();
    expect(band.source).toBe("");
    expect(band.headlines).toEqual([
      "Waschen: Baumwolle Rest 42 min",
      "Druckt: test.gcode 25 %",
    ]);
  });

  it("shows the printer one-liner per state and hides it offline/idle", async () => {
    const fluidd = new FakeFluiddClient();
    const service = await startService({ sources: ["fluidd"], fluiddClient: fluidd });

    const repoll = () => service.start(); // idempotent: re-applies the fake's state

    fluidd.status = printingStatus(); // printing
    await repoll();
    expect(await bandOf(service)).toEqual(["Druckt: test.gcode 25 %"]);

    fluidd.status = printingStatus();
    (fluidd.status.result!.status!.print_stats as any).state = "paused";
    await repoll();
    expect(await bandOf(service)).toEqual(["Druckt: test.gcode 25 %"]);

    fluidd.status = printingStatus();
    const stats: any = fluidd.status.result!.status!.print_stats;
    stats.state = "complete";
    stats.total_duration = 3725;
    await repoll();
    expect(await bandOf(service)).toEqual(["Fertig in 01:02"]);

    fluidd.status = printingStatus();
    (fluidd.status.result!.status!.print_stats as any).state = "standby";
    await repoll();
    expect(await bandOf(service)).toEqual([]);

    fluidd.offline = true;
    await repoll();
    expect(await bandOf(service)).toEqual([]);
  });

  it("keeps the last printer data when the status query fails", async () => {
    const fluidd = new FakeFluiddClient();
    const service = await startService({ sources: ["fluidd"], fluiddClient: fluidd });
    fluidd.status = new Error("printer busy");
    expect(await bandOf(service)).toEqual(["Druckt: test.gcode 25 %"]);
  });

  it("shows the washer one-liner per state and hides it off/ready", async () => {
    const washing = new FakeWashingClient();
    const service = await startService({ sources: ["washing"], washingClient: washing });

    washing.snap = washingSnapshot({ operationState: "Pause" });
    await service.start(); // re-poll applies the new snapshot
    expect(await bandOf(service)).toEqual(["Waschen: Baumwolle Rest 42 min"]);

    washing.snap = washingSnapshot({ operationState: "DelayedStart" });
    await service.start();
    expect(await bandOf(service)).toEqual(["Waschen: Baumwolle Start in 42 min"]);

    washing.snap = washingSnapshot({ operationState: "ActionRequired" });
    await service.start();
    expect(await bandOf(service)).toEqual(["Waschen: Bitte nachsehen!"]);

    washing.snap = washingSnapshot({ operationState: "Error" });
    await service.start();
    expect(await bandOf(service)).toEqual(["Waschen: Fehler"]);

    washing.snap = washingSnapshot({ operationState: "Finished" });
    await service.start();
    expect(await bandOf(service)).toEqual(["Waschen: fertig"]);

    washing.snap = washingSnapshot({ operationState: "Ready" });
    await service.start();
    expect(await bandOf(service)).toEqual([]);

    washing.snap = washingSnapshot({ applianceOnline: false });
    await service.start();
    expect(await bandOf(service)).toEqual([]);
  });

  it("hides the fertig line after the 30 min window", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(0);
    const washing = new FakeWashingClient();
    washing.snap = washingSnapshot({ operationState: "Finished" });
    const service = await startService({ sources: ["washing"], washingClient: washing });
    expect(await bandOf(service)).toEqual(["Waschen: fertig"]);
    vi.setSystemTime(29 * 60 * 1000);
    expect(await bandOf(service)).toEqual(["Waschen: fertig"]);
    vi.setSystemTime(31 * 60 * 1000);
    expect(await bandOf(service)).toEqual([]);
  });

  it("counts the remaining time down live (Auto-Counting)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(0);
    const washing = new FakeWashingClient();
    washing.snap = washingSnapshot({ remainingSeconds: 120 });
    const service = await startService({ sources: ["washing"], washingClient: washing });
    expect(await bandOf(service)).toEqual(["Waschen: Baumwolle Rest 2 min"]);
    vi.setSystemTime(60 * 1000);
    expect(await bandOf(service)).toEqual(["Waschen: Baumwolle Rest 1 min"]);
  });

  it("falls through to the news feed when nothing is active", async () => {
    const washing = new FakeWashingClient();
    washing.snap = washingSnapshot({ operationState: "Ready" });
    const service = await startService({
      sources: ["washing"],
      washingClient: washing,
      fallbackFeedUrl: "https://www.tagesschau.de/xml/rss2/",
      rssFetcher: async () => FEED,
    });
    const band = await service.band();
    expect(band.source).toBe("tagesschau");
    expect(band.headlines).toEqual(["Erste Schlagzeile", "Zweite Schlagzeile"]);
  });

  it("goes dark when nothing is active and no feed is configured", async () => {
    const washing = new FakeWashingClient();
    washing.snap = washingSnapshot({ operationState: "Ready" });
    const service = await startService({ sources: ["washing"], washingClient: washing });
    const band = await service.band();
    expect(band.headlines).toEqual([]);
  });

  it("keeps the last fallback headlines when the feed fails", async () => {
    const washing = new FakeWashingClient();
    washing.snap = washingSnapshot({ operationState: "Ready" });
    let fail = false;
    const service = await startService({
      sources: ["washing"],
      washingClient: washing,
      fallbackFeedUrl: "https://www.tagesschau.de/xml/rss2/",
      rssFetcher: async () => {
        if (fail) {
          throw new Error("feed down");
        }
        return FEED;
      },
    });
    fail = true;
    await service.start(); // the news cadence poll fails
    const band = await service.band();
    expect(band.headlines).toEqual(["Erste Schlagzeile", "Zweite Schlagzeile"]);
  });

  it("closes the washing client on stop", async () => {
    const washing = new FakeWashingClient();
    const service = await startService({ sources: ["washing"], washingClient: washing });
    service.stop();
    expect(washing.closed).toBe(true);
  });
});
