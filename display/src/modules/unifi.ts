import axios from "axios";
import * as https from "https";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";

/**
 * Unifi (issue #29): network overview of the local UniFi OS console on
 * the LED matrix - „Netzwerk OK" (green shield, client count) vs. alarm
 * (a subsystem is not ok, WAN down first of all). One proxy-API endpoint
 * (stat/health) carries the whole overview; the threat count stays away
 * until IPS events are readable (#29: Q11, no fake zero), the detail
 * dashboard is the follow-up module (#65). The hud slot always rotates
 * (#29: Q8 - no active() gating, unlike spotify/washing), the status
 * footer line is always visible (Q9), unlike the other sources.
 * Guarded like every fetcher (ADR-0001 / #17): a failed poll keeps the
 * last data, it can never kill the display child.
 */

const POLL_MS = 60 * 1000;
const LINE = 10; // line pitch for the 5x8 text font
const ICON_SIZE = 28; // pixel-art shield, left of the text block
const ICON_GAP = 4; // pixels between icon and text

/** Panel labels for the stat/health subsystem names. */
const SUBSYSTEM_LABELS: Record<string, string> = {
  wan: "WAN",
  lan: "LAN",
  wlan: "WLAN",
  www: "Internet",
  vpn: "VPN",
};

/** One subsystem row of the proxy API's stat/health response. */
export interface HealthEntry {
  subsystem?: string;
  status?: string;
  num_user?: number;
  num_guest?: number;
  num_iot?: number;
}

/** The console endpoints the module (and the status footer, like the
 * MoonrakerClient pattern) needs; injectable for tests. */
export interface UnifiClient {
  health(): Promise<HealthEntry[]>;
}

/** Plain HTTP client for the UniFi OS proxy API; also used by the
 * status footer, which needs the health data while the unifi module
 * is not running. The console's certificate is self-signed, so TLS
 * verification must be off, like for every local device. A scheme or
 * trailing slash in UNIFI_HOST is normalized away. */
export class UnifiProxyClient implements UnifiClient {
  constructor(
    private host: string,
    private apiKey?: string,
    private site = "default"
  ) {}

  async health(): Promise<HealthEntry[]> {
    const base = this.host.replace(/^https?:\/\//, "").replace(/\/+$/, "");
    const response = await axios.get(
      `https://${base}/proxy/network/api/s/${this.site}/stat/health`,
      {
        headers: this.apiKey ? { "X-API-KEY": this.apiKey } : {},
        httpsAgent: new https.Agent({ rejectUnauthorized: false }),
      }
    );
    return (response.data?.data ?? []) as HealthEntry[];
  }
}

/**
 * The alarm reason from a health snapshot, null when all subsystems
 * are ok (#29: Q4 - deliberately only these two kinds, WAN down and
 * non-ok subsystem health; IPS events and unknown clients stay out).
 */
export function unifiAlarm(entries: HealthEntry[]): string | null {
  const label = (name?: string) => SUBSYSTEM_LABELS[name ?? ""] ?? (name ?? "Subsystem");
  for (const entry of entries) {
    if (entry.status && entry.status !== "ok") {
      return entry.subsystem === "wan" ? "WAN DOWN" : `${label(entry.subsystem)}-Störung`;
    }
  }
  return null;
}

/** The connected client count: user + guest + IoT summed over the
 * subsystem rows (the counters sit per subsystem, e.g. wlan and lan). */
export function unifiClientCount(entries: HealthEntry[]): number {
  return entries.reduce(
    (sum, entry) =>
      sum + (entry.num_user ?? 0) + (entry.num_guest ?? 0) + (entry.num_iot ?? 0),
    0
  );
}

export class UnifiModule implements Module {
  readonly name = "unifi";
  private font: FontInstance;
  private client: UnifiClient;
  private connected = false;
  private health: HealthEntry[] = [];
  private updater: NodeJS.Timeout | null = null;

  constructor(
    host: string,
    apiKey: string | undefined,
    font: FontInstance,
    client?: UnifiClient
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
   * A failed poll marks the console offline and keeps the last health
   * data (ADR-0001) - the module shows „UniFi offline" and retries.
   */
  private async poll(): Promise<void> {
    try {
      this.health = await this.client.health();
      this.connected = true;
    } catch (error: any) {
      console.error("[Unifi] poll failed, keeping last data:", error?.message ?? error);
      this.connected = false;
    }
  }

  draw(renderer: Renderer, area: DrawArea): void {
    renderer.font(this.font).fgColor(0xffffff);
    const alarmText = this.connected ? unifiAlarm(this.health) : null;
    const alarm = alarmText !== null;
    const headline = !this.connected ? "UniFi offline" : alarm ? "Alarm" : "Netzwerk OK";
    const detail = !this.connected ? null : (alarmText ?? `${unifiClientCount(this.health)} Clients`);
    const contentHeight = this.font.height() + (detail ? LINE : 0);
    const offsetY = area.y + Math.max(0, Math.floor((area.height - Math.max(ICON_SIZE, contentHeight)) / 2));
    const iconColor = !this.connected ? 0x808080 : alarm ? 0xff3333 : 0x00cc44;
    this.drawIcon(renderer, area.x, offsetY, iconColor, alarm);
    renderer.fgColor(0xffffff);
    const x = area.x + ICON_SIZE + ICON_GAP;
    let y = offsetY;
    renderer.drawText(headline, x, y);
    if (detail) {
      y += LINE;
      renderer.drawText(detail, x, y);
    }
  }

  /** A small pixel-art shield: outline, tapering to a point, with a
   * check mark when ok and an exclamation mark when alarming; empty
   * when the console is offline. */
  private drawIcon(renderer: Renderer, x: number, y: number, color: number, alarm: boolean): void {
    renderer.fgColor(color);
    const w = ICON_SIZE - 1;
    const half = Math.floor(ICON_SIZE / 2);
    const cx = x + Math.floor(ICON_SIZE / 2);
    renderer
      .drawLine(x + 3, y, x + w - 3, y) // top edge
      .drawLine(x + 2, y + 1, x + 2, y + half) // left side
      .drawLine(x + w - 2, y + 1, x + w - 2, y + half) // right side
      .drawLine(x + 2, y + half, cx, y + ICON_SIZE - 1) // left taper
      .drawLine(x + w - 2, y + half, cx, y + ICON_SIZE - 1); // right taper
    if (alarm) {
      renderer.drawLine(cx, y + 7, cx, y + 15).setPixel(cx, y + 18);
    } else {
      renderer.drawLine(x + 8, y + 13, x + 12, y + 17).drawLine(x + 12, y + 17, x + 20, y + 7);
    }
  }
}
