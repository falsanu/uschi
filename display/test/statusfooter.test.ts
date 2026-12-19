import { afterEach, describe, expect, it, vi } from "vitest";
import { StatusFooterService, StatusSource } from "../src/modules/statusfooter";
import { FluiddClient, StatusResponse } from "../src/modules/fluidd";
import { WashingClient, WashingSnapshot } from "../src/modules/washing";
import { UnifiClient, HealthEntry } from "../src/modules/unifi";
import { TeamLiveScore, MatchData } from "../src/modules/livescore";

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

/** Injectable fake UniFi console, like unifi.test.ts. */
class FakeUnifiClient implements UnifiClient {
  /** Not named health: a field would shadow the interface method. */
  healthData: HealthEntry[] | Error = okHealth();

  async health(): Promise<HealthEntry[]> {
    if (this.healthData instanceof Error) {
      throw this.healthData;
    }
    return this.healthData;
  }
}

/** All-ok subsystem rows, like the live inventory shape. */
function okHealth(overrides: Partial<Record<string, Partial<HealthEntry>>> = {}): HealthEntry[] {
  return ["wlan", "wan", "www", "lan", "vpn"].map((subsystem) => ({
    subsystem,
    status: "ok",
    num_user: 0,
    num_guest: 0,
    num_iot: 0,
    ...(overrides[subsystem] ?? {}),
  }));
}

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

  it("bands the unifi line even when everything is ok (#29: Q9, always visible)", async () => {
    const unifi = new FakeUnifiClient();
    unifi.healthData = okHealth({ wlan: { num_user: 25 }, lan: { num_user: 2, num_iot: 1 } });
    const service = await startService({ sources: ["unifi"], unifiClient: unifi });
    expect(await bandOf(service)).toEqual(["Netz: OK, 28 Clients"]);
  });

  it("bands the unifi alarm instead of the all-clear line", async () => {
    const unifi = new FakeUnifiClient();
    unifi.healthData = okHealth({ lan: { status: "error" } });
    const service = await startService({ sources: ["unifi"], unifiClient: unifi });
    expect(await bandOf(service)).toEqual(["Netz: LAN-Störung"]);
  });

  it("bands Netz: offline when the console is unreachable", async () => {
    const unifi = new FakeUnifiClient();
    unifi.healthData = new Error("connection refused");
    const service = await startService({ sources: ["unifi"], unifiClient: unifi });
    expect(await bandOf(service)).toEqual(["Netz: offline"]);
  });

  it("bands unifi alongside fluidd and washing in configured order", async () => {
    const service = await startService({
      sources: ["unifi", "fluidd"],
      unifiClient: new FakeUnifiClient(),
      fluiddClient: new FakeFluiddClient(),
    });
    expect(await bandOf(service)).toEqual(["Netz: OK, 0 Clients", "Druckt: test.gcode 25 %"]);
  });

  it("bands the favorite's live score as the team line (#102)", async () => {
    const kickoff = Date.parse("2026-12-19T12:00:00Z");
    const match: MatchData = {
      matchDateTime: "2026-12-19T13:00:00",
      matchDateTimeUTC: "2026-12-19T12:00:00Z",
      team1: { shortName: "St. Pauli", teamName: "FC St. Pauli" },
      team2: { shortName: "Hertha", teamName: "Hertha BSC" },
      goals: [{ scoreTeam1: 0, scoreTeam2: 1 }],
    };
    const teamScore = new TeamLiveScore("Hertha", {
      fetcher: async (league) => (league === "bl2" ? [match] : []),
      clock: () => kickoff + 30 * 60 * 1000,
    });
    const service = await startService({
      sources: ["team", "fluidd"],
      teamScore,
      fluiddClient: new FakeFluiddClient(),
    });
    expect(await bandOf(service)).toEqual(["St. Pauli 0:1 Hertha live", "Druckt: test.gcode 25 %"]);
    service.stop();
  });

  it("leaves out the team line when no match runs", async () => {
    const teamScore = new TeamLiveScore("Hertha", { fetcher: async () => [] });
    const service = await startService({ sources: ["team"], teamScore });
    expect(await bandOf(service)).toEqual([]);
    service.stop();
  });
});
