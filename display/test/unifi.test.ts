import { afterEach, describe, expect, it } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import {
  UnifiModule,
  UnifiClient,
  HealthEntry,
  unifiAlarm,
  unifiClientCount,
} from "../src/modules/unifi";

const font = { stringWidth: (t: string) => t.length * 5, height: () => 8 };
const area = { x: 3, y: 27, width: 186, height: 82 };

/** Injectable fake console: everything is settable per test. The data
 * property is named healthData - a field named health would shadow the
 * interface method of the same name. */
class FakeClient implements UnifiClient {
  healthData: HealthEntry[] | Error = okHealth();

  async health(): Promise<HealthEntry[]> {
    if (this.healthData instanceof Error) {
      throw this.healthData;
    }
    return this.healthData;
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

/** Builds a started module; every started module is stopped after its test. */
const started: UnifiModule[] = [];
async function startModule(client: FakeClient): Promise<UnifiModule> {
  const module = new UnifiModule("https://console:443", "key", font, client);
  await module.start();
  started.push(module);
  return module;
}

afterEach(() => {
  while (started.length) {
    started.pop()?.stop();
  }
});

describe("unifiAlarm", () => {
  it("stays null when every subsystem is ok", () => {
    expect(unifiAlarm(okHealth())).toBeNull();
  });

  it("names WAN DOWN when the wan subsystem is not ok", () => {
    expect(unifiAlarm(okHealth({ wan: { status: "error" } }))).toBe("WAN DOWN");
  });

  it("reports the first non-ok subsystem with its panel label", () => {
    expect(unifiAlarm(okHealth({ lan: { status: "error" } }))).toBe("LAN-Störung");
    expect(unifiAlarm(okHealth({ www: { status: "error" } }))).toBe("Internet-Störung");
  });
});

describe("unifiClientCount", () => {
  it("sums user, guest and IoT over all subsystem rows", () => {
    const entries = okHealth({ wlan: { num_user: 25 }, lan: { num_user: 2, num_iot: 1 } });
    expect(unifiClientCount(entries)).toBe(28);
  });

  it("is zero on an empty snapshot", () => {
    expect(unifiClientCount([])).toBe(0);
  });
});

describe("UnifiModule", () => {
  it("draws the all-clear state: headline and client count", async () => {
    const client = new FakeClient();
    client.healthData = okHealth({ wlan: { num_user: 25 }, lan: { num_user: 2, num_iot: 1 } });
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    const drawn = renderer.textOps.map((op) => op.text);
    expect(drawn).toEqual(["Netzwerk OK", "28 Clients"]);
  });

  it("draws an alarm when a subsystem is not ok", async () => {
    const client = new FakeClient();
    client.healthData = okHealth({ lan: { status: "error", num_user: 2, num_iot: 1 } });
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).toEqual(["Alarm", "LAN-Störung"]);
  });

  it("draws WAN DOWN when the wan subsystem is not ok", async () => {
    const client = new FakeClient();
    client.healthData = okHealth({ wan: { status: "error" } });
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).toEqual(["Alarm", "WAN DOWN"]);
  });

  it("shows UniFi offline when the console is unreachable, keeps no alarm", async () => {
    const client = new FakeClient();
    client.healthData = okHealth();
    const module = await startModule(client);
    client.healthData = new Error("connection refused");
    await module.start(); // second poll hits the offline guard
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).toEqual(["UniFi offline"]);
  });
});
