import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";
import {
  UnifiProxyClient,
  UnifiDetailClient,
  GatewayEntry,
  HealthEntry,
  subsystemLabel,
} from "./unifi.js";
import { KEY_BLUE } from "./status.js";

/**
 * Unifi detail (issue #65): the network dashboard as a companion to
 * the unifi overview (#29), laid out like the status page (#44): a
 * centered title line in spleen-6x12, below it one 5x8 line per
 * subsystem - the key in the header's house blue, the value in the
 * subsystem's state color (green ok, red troubled) - plus the last
 * speedtest. Never in the hud rotation and never in the status footer:
 * those belong to the overview. Client-counters come from
 * stat/health, WAN data from the gateway device in stat/device; the
 * speedtest line appears only with real values (no fake zeros), the
 * threat line only once IPS events are readable (both decided in the
 * #29 grilling). Guarded like every fetcher (ADR-0001 / #17): a failed
 * poll keeps the last data, it can never kill the display child.
 */

const POLL_MS = 60 * 1000;
const LINE_PITCH = 10; // 5x8 line pitch (height + 2, like the status page)
const TITLE_GAP = 3; // pixels between the title and the first line
/** The dashboard rows, fixed regardless of the API's row order. */
const SUBSYSTEM_ORDER = ["wan", "wlan", "lan", "www", "vpn"];

/** Green for an ok value, red for a troubled one - the overview's
 * shield colors, on the values instead of the dots. */
const OK_GREEN = 0x00cc44;
const ALERT_RED = 0xff3333;

/** One dashboard line in the status-page shape: blue key, colored value. */
export interface DashboardLine {
  key: string;
  value: string;
  color: number;
}

/** The connected client count of one subsystem row. */
function rowClients(entry: HealthEntry): number {
  return (entry.num_user ?? 0) + (entry.num_guest ?? 0) + (entry.num_iot ?? 0);
}

export class UnifiDetailModule implements Module {
  readonly name = "unifidetail";
  private titleFont: FontInstance;
  private textFont: FontInstance;
  private client: UnifiDetailClient;
  private connected = false;
  private health: HealthEntry[] = [];
  private gateway: GatewayEntry | null = null;
  private updater: NodeJS.Timeout | null = null;

  constructor(
    host: string,
    apiKey: string | undefined,
    fonts: { titleFont: FontInstance; textFont: FontInstance },
    client?: UnifiDetailClient
  ) {
    this.titleFont = fonts.titleFont;
    this.textFont = fonts.textFont;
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
    renderer.fgColor(0xffffff);
    if (!this.connected) {
      const headline = "UniFi offline";
      const font = this.textFont;
      renderer.font(font);
      const x = area.x + 2 + Math.max(0, Math.floor((area.width - 4 - font.stringWidth(headline)) / 2));
      const y = area.y + Math.max(0, Math.floor((area.height - font.height()) / 2));
      renderer.drawText(headline, x, y);
      return;
    }
    const maxWidth = area.width - 4;

    // the title line: centered in spleen-6x12, degrading to 5x8 when
    // too wide for the area (the status page pattern)
    const title = "Netzwerk";
    const titleFont =
      this.titleFont.stringWidth(title) <= maxWidth ? this.titleFont : this.textFont;
    renderer.font(titleFont).drawText(
      title,
      area.x + 2 + Math.max(0, Math.floor((maxWidth - titleFont.stringWidth(title)) / 2)),
      area.y
    );

    // the 5x8 lines: key segment in house blue, value in its state color
    let y = area.y + titleFont.height() + TITLE_GAP;
    for (const line of this.dashboardLines()) {
      renderer.font(this.textFont);
      renderer.fgColor(KEY_BLUE);
      renderer.drawText(line.key, area.x + 2, y);
      renderer.fgColor(line.color);
      renderer.drawText(line.value, area.x + 2 + this.textFont.stringWidth(line.key), y);
      y += LINE_PITCH;
    }
    // back to white: whatever draws next keeps its color contract
    renderer.fgColor(0xffffff);
  }

  /** The dashboard lines: one per known subsystem, then the speedtest. */
  private dashboardLines(): DashboardLine[] {
    const byName = new Map(this.health.map((entry) => [entry.subsystem, entry]));
    const lines: DashboardLine[] = [];
    for (const name of SUBSYSTEM_ORDER) {
      const entry = byName.get(name);
      if (!entry) {
        continue;
      }
      const ok = entry.status === "ok";
      const color = ok ? OK_GREEN : ALERT_RED;
      let value: string;
      if (ok) {
        value = "ok";
        if (name === "wan" && this.gateway?.wan1?.latency !== undefined) {
          value = `${this.gateway.wan1.latency} ms`;
        } else if (name === "vpn") {
          // active Remote-Access-VPN users, when someone is dialed in
          const active = entry.remote_user_num_active ?? 0;
          if (active > 0) {
            value = `${active} Clients`;
          }
        } else if (name === "wlan" || name === "lan") {
          const clients = rowClients(entry);
          if (clients > 0) {
            value = `${clients} Clients`;
          }
        }
      } else {
        // a troubled subsystem with dropped devices names the count:
        // the number says more than a bare "Störung"
        value =
          (entry.num_disconnected ?? 0) > 0
            ? `Störung, ${entry.num_disconnected} offline`
            : "Störung";
      }
      lines.push({ key: `${subsystemLabel(name)}: `, value, color });
    }
    const speedtest = this.gateway?.["speedtest-status"];
    if (speedtest?.rundate && speedtest.xput_download) {
      const down = Math.round(speedtest.xput_download);
      const up = Math.round(speedtest.xput_upload ?? 0);
      lines.push({ key: "Speed: ", value: `${down}/${up} Mbit`, color: 0xffffff });
    }
    return lines;
  }
}
