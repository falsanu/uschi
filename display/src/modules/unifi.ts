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
  /** Devices adopted but not connected (the lan/wlan rows). */
  num_disconnected?: number;
  /** Active Remote-Access-VPN users (the vpn row). */
  remote_user_num_active?: number;
  /** The public WAN IPv4 (the wan row). */
  wan_ip?: string;
  /** The internet service provider's name (the wan row). */
  isp_name?: string;
  /** Live transfer rates in bytes/s (the wan row): download (rx). */
  "rx_bytes-r"?: number;
  /** Live transfer rates in bytes/s (the wan row): upload (tx). */
  "tx_bytes-r"?: number;
}

/** The console endpoints the module (and the status footer, like the
 * MoonrakerClient pattern) needs; injectable for tests. */
export interface UnifiClient {
  health(): Promise<HealthEntry[]>;
}

/** The gateway device fields the detail module (#65) needs from
 * stat/device - WAN latency/availability plus the last speedtest. */
export interface GatewayEntry {
  wan1?: { latency?: number; availability?: number };
  "speedtest-status"?: {
    rundate?: number;
    xput_download?: number;
    xput_upload?: number;
    latency?: number;
  };
}

/** The detail module's client (#65): health plus the gateway device;
 * extends UnifiClient, so the shared proxy client serves both modules. */
export interface UnifiDetailClient extends UnifiClient {
  gateway(): Promise<GatewayEntry | null>;
}

/** Plain HTTP client for the UniFi OS proxy API; also used by the
 * status footer, which needs the health data while the unifi module
 * is not running. The console's certificate is self-signed, so TLS
 * verification must be off, like for every local device. A scheme or
 * trailing slash in UNIFI_HOST is normalized away. */
export class UnifiProxyClient implements UnifiDetailClient {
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

  /** The first device with a wan1 block (the gateway), null when the
   * site has no gateway. */
  async gateway(): Promise<GatewayEntry | null> {
    const base = this.host.replace(/^https?:\/\//, "").replace(/\/+$/, "");
    const response = await axios.get(
      `https://${base}/proxy/network/api/s/${this.site}/stat/device`,
      {
        headers: this.apiKey ? { "X-API-KEY": this.apiKey } : {},
        httpsAgent: new https.Agent({ rejectUnauthorized: false }),
      }
    );
    const devices = (response.data?.data ?? []) as Array<Record<string, unknown>>;
    const gateway = devices.find((device) => device["wan1"]);
    return (gateway as GatewayEntry) ?? null;
  }
}

/** Panel label for a stat/health subsystem name. */
export function subsystemLabel(name?: string): string {
  return SUBSYSTEM_LABELS[name ?? ""] ?? (name ?? "Subsystem");
}

/**
 * The alarm reason from a health snapshot, null when all subsystems
 * are ok (#29: Q4 - deliberately only these two kinds, WAN down and
 * non-ok subsystem health; IPS events and unknown clients stay out).
 */
export function unifiAlarm(entries: HealthEntry[]): string | null {
  for (const entry of entries) {
    if (entry.status && entry.status !== "ok") {
      return entry.subsystem === "wan" ? "WAN DOWN" : `${subsystemLabel(entry.subsystem)}-Störung`;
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

/**
 * Pixel art rasterized from the Tabler icon set (the web frontend's UI
 * pack, MIT): the filled shield-check, plus the plain filled shield
 * with a punched exclamation mark (alarm) and an X (offline).
 */
const SHIELD_CHECK: string[] = [
  "............................",
  "............................",
  ".............##.............",
  "............####............",
  "..........########..........",
  ".......##############.......",
  "...######################...",
  "...######################...",
  "..########################..",
  "..########################..",
  "..########################..",
  "..##############..########..",
  "..#############...########..",
  "..########.###...#########..",
  "...#######......#########...",
  "...########....##########...",
  "...#########..###########...",
  "....####################....",
  "....####################....",
  ".....##################.....",
  "......################......",
  "......################......",
  "........############........",
  ".........##########.........",
  "..........########..........",
  ".............##.............",
  "............................",
  "............................",
];

const SHIELD_EXCLAMATION: string[] = [
  "............................",
  "............................",
  ".............##.............",
  "............####............",
  "..........########..........",
  ".......##############.......",
  "...######################...",
  "...######################...",
  "..########################..",
  "..###########..###########..",
  "..###########..###########..",
  "..###########..###########..",
  "..###########..###########..",
  "..###########..###########..",
  "...##########..##########...",
  "...##########..##########...",
  "...##########..##########...",
  "....#########..#########....",
  "....####################....",
  ".....##################.....",
  "......#######..#######......",
  "......#######..#######......",
  "........############........",
  ".........##########.........",
  "..........########..........",
  ".............##.............",
  "............................",
  "............................",
];

const SHIELD_X: string[] = [
  "............................",
  "............................",
  ".............##.............",
  "............####............",
  "..........########..........",
  ".......##############.......",
  "...######################...",
  "...######################...",
  "..#####..##########..#####..",
  "..######..########..######..",
  "..#######..######..#######..",
  "..########..####..########..",
  "..#########..##..#########..",
  "..##########....##########..",
  "...##########..##########...",
  "...#########....#########...",
  "...########..##..########...",
  "....######..####..######....",
  "....#####..######..#####....",
  ".....###..########..###.....",
  "......#..##########..#......",
  "......################......",
  "........############........",
  ".........##########.........",
  "..........########..........",
  ".............##.............",
  "............................",
  "............................",
];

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
    const icon = !this.connected ? SHIELD_X : alarm ? SHIELD_EXCLAMATION : SHIELD_CHECK;
    renderer.fgColor(iconColor);
    for (let row = 0; row < icon.length; row++) {
      for (let col = 0; col < icon[row].length; col++) {
        if (icon[row][col] === "#") {
          renderer.setPixel(area.x + col, offsetY + row);
        }
      }
    }
    renderer.fgColor(0xffffff);
    const x = area.x + ICON_SIZE + ICON_GAP;
    let y = offsetY;
    renderer.drawText(headline, x, y);
    if (detail) {
      y += LINE;
      renderer.drawText(detail, x, y);
    }
  }
}
