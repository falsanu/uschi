import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";
import {
  UnifiProxyClient,
  UnifiDetailClient,
  GatewayEntry,
  HealthEntry,
  subsystemLabel,
} from "./unifi.js";

/**
 * Unifi detail (issue #65): the network dashboard as a companion to
 * the unifi overview (#29) - one frame with one line per subsystem
 * (status dot + value), the WAN latency and the last speedtest. Never
 * in the hud rotation and never in the status footer: those belong to
 * the overview. Client-counters come from stat/health, WAN data from
 * the gateway device in stat/device; the speedtest line appears only
 * with real values (no fake zeros), the threat line only once IPS
 * events are readable (both decided in the #29 grilling). Guarded like
 * every fetcher (ADR-0001 / #17): a failed poll keeps the last data,
 * it can never kill the display child.
 */

const POLL_MS = 60 * 1000;
const LINE = 10; // line pitch for the 5x8 text font
const DOT = 3; // status dot, left of the label
const DOT_GAP = 8; // pixels between dot and label
/** The dashboard rows, fixed regardless of the API's row order. */
const SUBSYSTEM_ORDER = ["wan", "wlan", "lan", "www", "vpn"];

/** The connected client count of one subsystem row. */
function rowClients(entry: HealthEntry): number {
  return (entry.num_user ?? 0) + (entry.num_guest ?? 0) + (entry.num_iot ?? 0);
}

export class UnifiDetailModule implements Module {
  readonly name = "unifidetail";
  private font: FontInstance;
  private client: UnifiDetailClient;
  private connected = false;
  private health: HealthEntry[] = [];
  private gateway: GatewayEntry | null = null;
  private updater: NodeJS.Timeout | null = null;

  constructor(
    host: string,
    apiKey: string | undefined,
    font: FontInstance,
    client?: UnifiDetailClient
  ) {
    this.font = font;
    this.client = client ?? new UnifiProxyClient(host, apiKey);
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
   * Connection and data are two separate guards (like fluidd): an
   * unreachable console shows „UniFi offline", while a failing gateway
   * fetch keeps the last health data and stays connected.
   */
  private async poll(): Promise<void> {
    try {
      this.health = await this.client.health();
      this.connected = true;
    } catch (error: any) {
      this.connected = false;
      return;
    }
    try {
      this.gateway = await this.client.gateway();
    } catch (error: any) {
      console.error("[UnifiDetail] gateway poll failed, keeping last data:", error?.message ?? error);
    }
  }

  draw(renderer: Renderer, area: DrawArea): void {
    renderer.font(this.font).fgColor(0xffffff);
    if (!this.connected) {
      const headline = "UniFi offline";
      const x = area.x + Math.max(0, Math.floor((area.width - this.font.stringWidth(headline)) / 2));
      const y = area.y + Math.max(0, Math.floor((area.height - this.font.height()) / 2));
      renderer.drawText(headline, x, y);
      return;
    }
    const rows = this.dashboardRows();
    const contentHeight = rows.length * LINE;
    let y = area.y + Math.max(0, Math.floor((area.height - contentHeight) / 2));
    for (const row of rows) {
      if (row.dotColor !== null) {
        renderer.fgColor(row.dotColor);
        for (let dy = 0; dy < DOT; dy++) {
          for (let dx = 0; dx < DOT; dx++) {
            renderer.setPixel(area.x + dx, y + 2 + dy);
          }
        }
        renderer.fgColor(0xffffff);
      }
      if (row.text) {
        renderer.drawText(row.text, area.x + DOT_GAP, y);
      }
      y += LINE;
    }
  }

  /** The dashboard lines: one per known subsystem, then the speedtest. */
  private dashboardRows(): Array<{ text: string | null; dotColor: number | null }> {
    const byName = new Map(this.health.map((entry) => [entry.subsystem, entry]));
    const rows: Array<{ text: string | null; dotColor: number | null }> = [];
    for (const name of SUBSYSTEM_ORDER) {
      const entry = byName.get(name);
      if (!entry) {
        continue;
      }
      const ok = entry.status === "ok";
      const dotColor = ok ? 0x00cc44 : 0xff3333;
      let value = "";
      if (name === "wan" && this.gateway?.wan1?.latency !== undefined) {
        value = `  ${this.gateway.wan1.latency} ms`;
      } else if (name === "wlan" || name === "lan") {
        const clients = rowClients(entry);
        if (clients > 0) {
          value = `  ${clients} CL`;
        }
      }
      rows.push({ text: `${subsystemLabel(name)}${value}`, dotColor });
    }
    const speedtest = this.gateway?.["speedtest-status"];
    if (speedtest?.rundate && speedtest.xput_download) {
      const down = Math.round(speedtest.xput_download);
      const up = Math.round(speedtest.xput_upload ?? 0);
      rows.push({ text: `Speedtest  ${down}/${up} Mbit`, dotColor: null });
    }
    return rows;
  }
}
