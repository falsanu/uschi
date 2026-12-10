import { afterEach, describe, expect, it } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import {
  UnifiDetailModule,
  UnifiDetailClient,
  GatewayEntry,
} from "../src/modules/unifidetail";
import { HealthEntry } from "../src/modules/unifi";
import { KEY_BLUE } from "../src/modules/status";

const titleFont = { stringWidth: (t: string) => t.length * 6, height: () => 12 };
const textFont = { stringWidth: (t: string) => t.length * 5, height: () => 8 };
const fonts = { titleFont, textFont };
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
    num_disconnected: 0,
    remote_user_num_active: 0,
    ...(subsystem === "wan"
      ? {
          wan_ip: "91.64.142.234",
          isp_name: "Vodafone Germany",
          "rx_bytes-r": 49243,
          "tx_bytes-r": 14425,
        }
      : {}),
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
  const module = new UnifiDetailModule("https://console:443", "key", fonts, client);
  await module.start();
  started.push(module);
  return module;
}

afterEach(() => {
  while (started.length) {
    started.pop()?.stop();
  }
});

/** Records the fg color of every drawText call (the plain MemoryRenderer
 * does not rasterize text, so the color lives only here). */
class ColorRenderer extends MemoryRenderer {
  readonly colorOps: Array<{ text: string; color: number }> = [];
  drawText(text: string, x: number, y: number): Renderer {
    this.colorOps.push({ text, color: this.readFgColor() });
    return super.drawText(text, x, y);
  }
}

describe("UnifiDetailModule", () => {
  it("draws the status-page layout: title, blue keys, values, speedtest", async () => {
    const client = new FakeClient();
    client.healthData = okHealth({ wlan: { num_user: 25 }, lan: { num_user: 2, num_iot: 1 } });
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    const drawn = renderer.textOps.map((op) => op.text);
    // title first, then key/value per line in the fixed row order
    expect(drawn).toEqual([
      "Netzwerk",
      "WAN: ",
      "18 ms · 91.64.142.234",
      "WLAN: ",
      "25 Clients",
      "LAN: ",
      "3 Clients",
      "Internet: ",
      "Vodafone Germany",
      "VPN: ",
      "ok",
      "Traffic: ",
      "48/14 KB/s",
      "Speed: ",
      "930/53 Mbit",
    ]);
  });

  it("colors keys blue and values by state: green ok, red troubled, white speed", async () => {
    const client = new FakeClient();
    client.healthData = okHealth({ lan: { status: "error", num_user: 2 } });
    const module = await startModule(client);
    const renderer = new ColorRenderer();
    module.draw(renderer, area as any);
    const colorOf = (text: string) =>
      renderer.colorOps.find((op) => op.text === text)?.color;
    expect(colorOf("Netzwerk")).toBe(0xffffff); // title in white
    expect(colorOf("WAN: ")).toBe(KEY_BLUE); // keys in house blue
    expect(colorOf("LAN: ")).toBe(KEY_BLUE);
    expect(colorOf("Speed: ")).toBe(KEY_BLUE);
    expect(colorOf("18 ms · 91.64.142.234")).toBe(0x00cc44); // ok values in green
    expect(colorOf("Vodafone Germany")).toBe(0x00cc44);
    expect(colorOf("ok")).toBe(0x00cc44);
    expect(colorOf("48/14 KB/s")).toBe(0xffffff); // live traffic in white
    expect(colorOf("Störung")).toBe(0xff3333); // troubled value in red
    expect(colorOf("930/53 Mbit")).toBe(0xffffff); // speedtest value in white
  });

  it("shows the active VPN users in the VPN line", async () => {
    const client = new FakeClient();
    client.healthData = okHealth({ vpn: { remote_user_num_active: 2 } });
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    const drawn = renderer.textOps.map((op) => op.text);
    expect(drawn).toContain("VPN: ");
    expect(drawn).toContain("2 Clients");
  });

  it("names dropped devices on a troubled subsystem", async () => {
    const client = new FakeClient();
    client.healthData = okHealth({ lan: { status: "error", num_disconnected: 1 } });
    const module = await startModule(client);
    const renderer = new ColorRenderer();
    module.draw(renderer, area as any);
    const drawn = renderer.textOps.map((op) => op.text);
    expect(drawn).toContain("Störung, 1 offline");
    expect(renderer.colorOps.find((op) => op.text === "Störung, 1 offline")?.color).toBe(0xff3333);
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
    expect(drawn).not.toContain("Speed: ");
    expect(drawn[drawn.length - 1]).toBe("48/14 KB/s");
  });

  it("skips subsystem rows the console does not report", async () => {
    const client = new FakeClient();
    client.healthData = okHealth().filter((entry) => entry.subsystem !== "vpn");
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).not.toContain("VPN: ");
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
    expect(drawn[1]).toBe("WAN: ");
    expect(drawn[2]).toBe("18 ms · 91.64.142.234");
    expect(drawn).toContain("Speed: ");
  });
});
