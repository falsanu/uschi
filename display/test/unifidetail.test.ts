import { afterEach, describe, expect, it } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import {
  UnifiDetailModule,
  UnifiDetailClient,
  GatewayEntry,
} from "../src/modules/unifidetail";
import { HealthEntry } from "../src/modules/unifi";

const font = { stringWidth: (t: string) => t.length * 5, height: () => 8 };
const area = { x: 3, y: 27, width: 186, height: 82 };

/** Injectable fake console; the data fields are not named like the
 * interface methods (a class field would shadow the method). */
class FakeClient implements UnifiDetailClient {
  healthData: HealthEntry[] | Error = okHealth();
  gatewayData: GatewayEntry | null | Error = gateway();

  async health(): Promise<HealthEntry[]> {
    if (this.healthData instanceof Error) {
      throw this.healthData;
    }
    return this.healthData;
  }

  async gateway(): Promise<GatewayEntry | null> {
    if (this.gatewayData instanceof Error) {
      throw this.gatewayData;
    }
    return this.gatewayData;
  }
}

/** The live inventory shape: one row per subsystem, counters on the
 * rows that carry clients (wlan/lan). */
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

function gateway(overrides: Partial<GatewayEntry> = {}): GatewayEntry {
  return {
    wan1: { latency: 18, availability: 100 },
    "speedtest-status": {
      rundate: 1796931606,
      xput_download: 930.4,
      xput_upload: 53.2,
      latency: 12,
    },
    ...overrides,
  };
}

/** Builds a started module; every started module is stopped after its test. */
const started: UnifiDetailModule[] = [];
async function startModule(client: FakeClient): Promise<UnifiDetailModule> {
  const module = new UnifiDetailModule("https://console:443", "key", font, client);
  await module.start();
  started.push(module);
  return module;
}

afterEach(() => {
  while (started.length) {
    started.pop()?.stop();
  }
});

describe("UnifiDetailModule", () => {
  it("draws the dashboard: subsystem lines with values and the speedtest", async () => {
    const client = new FakeClient();
    client.healthData = okHealth({ wlan: { num_user: 25 }, lan: { num_user: 2, num_iot: 1 } });
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    const drawn = renderer.textOps.map((op) => op.text);
    // the fixed row order: wan with latency, wlan/lan with clients,
    // www/vpn as labels, then the rounded speedtest
    expect(drawn).toEqual([
      "WAN  18 ms",
      "WLAN  25 CL",
      "LAN  3 CL",
      "Internet",
      "VPN",
      "Speedtest  930/53 Mbit",
    ]);
  });

  it("colors the status dots: green for ok, red for a troubled subsystem", async () => {
    const client = new FakeClient();
    client.healthData = okHealth({ lan: { status: "error", num_user: 2 } });
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    // six rows (5 subsystems + speedtest) = 60 px in the 82 px area:
    // the block starts 11 px down, the dot sits 2 px into its row
    const dot = (line: number) => renderer.pixel(area.x + 1, area.y + 13 + line * 10);
    expect(dot(0)).toBe(0x00cc44); // wan
    expect(dot(1)).toBe(0x00cc44); // wlan
    expect(dot(2)).toBe(0xff3333); // lan
  });

  it("omits the speedtest line while no test has ever run", async () => {
    const client = new FakeClient();
    client.gatewayData = gateway({
      "speedtest-status": { rundate: 0, xput_download: 0, xput_upload: 0, latency: 0 },
    });
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    const drawn = renderer.textOps.map((op) => op.text);
    expect(drawn).not.toContain("Speedtest  0/0 Mbit");
    expect(drawn[drawn.length - 1]).toBe("VPN");
  });

  it("skips subsystem rows the console does not report", async () => {
    const client = new FakeClient();
    client.healthData = okHealth().filter((entry) => entry.subsystem !== "vpn");
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).not.toContain("VPN");
  });

  it("shows UniFi offline when the console is unreachable", async () => {
    const client = new FakeClient();
    client.healthData = new Error("connection refused");
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).toEqual(["UniFi offline"]);
  });

  it("keeps the last gateway data when its fetch fails (ADR-0001)", async () => {
    const client = new FakeClient();
    const module = await startModule(client);
    client.gatewayData = new Error("stat/device down");
    await module.start(); // second poll: health ok, gateway fails
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    const drawn = renderer.textOps.map((op) => op.text);
    expect(drawn[0]).toBe("WAN  18 ms");
    expect(drawn).toContain("Speedtest  930/53 Mbit");
  });
});
