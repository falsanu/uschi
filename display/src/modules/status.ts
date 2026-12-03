import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";
import { MISTRAL_TOKENS_FILE, readTokenLedger, tokenDayKey } from "../mistral.js";

/**
 * Status module (issue #44): the Uschi version prominent on the matrix,
 * below it the Pi's system state in 5x8 lines - plus, since #47, the
 * Mistral token consumption ("Tokens: <today> / <total>") when
 * MISTRAL_API_KEY is configured. The node version is deliberately not
 * on the panel (it only ever changes with a deploy, /api/status serves
 * it to the frontends); it keeps the line count low enough that the
 * Tokens line fits. No fetch - the display child reads the system and
 * the token ledger directly; the /api/status endpoint of the Core
 * serves the same data to the frontends.
 *
 * Guards per ADR-0001: every read is wrapped, a missing value becomes
 * "---" on the panel, never a throw that could kill the display child.
 */

export interface StatusSnapshot {
  version: string | null;
  hostname: string | null;
  ip: string | null;
  osName: string | null;
  osVersion: string | null;
  uptimeSec: number;
  cpuTemp: number | null;
  ramUsed: number;
  ramTotal: number;
  /** True when MISTRAL_API_KEY is set: the Tokens line only exists then. */
  mistralConfigured: boolean;
  /** Today's token total; null when no ledger file exists. */
  mistralTokensToday: number | null;
  /** The lifetime token total; null when no ledger file exists. */
  mistralTokensTotal: number | null;
}

/**
 * The root package.json: import.meta.dirname is display/src/modules (or
 * display/dist/modules), up 3 = repo/install root - the only package.json
 * that ever gets bumped (ADR-0004).
 */
export const ROOT_PACKAGE_JSON = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "package.json"
);

/** The version field of a package.json; null when missing or unreadable. */
export function readVersion(packageJsonFile: string): string | null {
  try {
    const version = JSON.parse(fs.readFileSync(packageJsonFile, "utf8"))?.version;
    return typeof version === "string" && version.trim() ? version.trim() : null;
  } catch {
    return null;
  }
}

/**
 * The CPU temperature in °C from /sys/class/thermal (the Pi reports
 * milli-degrees). null on every other host (macOS, container): a missing
 * sensor is a value, not an error.
 */
export function readCpuTemp(thermalRoot = "/sys/class/thermal"): number | null {
  try {
    const zones = fs
      .readdirSync(thermalRoot)
      .filter((entry) => /^thermal_zone\d+$/.test(entry))
      .sort();
    for (const zone of zones) {
      const raw = fs.readFileSync(path.join(thermalRoot, zone, "temp"), "utf8").trim();
      const milli = Number(raw);
      if (Number.isFinite(milli) && milli > 0) {
        return Math.round(milli / 100) / 10;
      }
    }
  } catch {
    // no thermal sysfs at all: not a Pi
  }
  return null;
}

/** The status lines' uptime: "42s", "3h 27m" or "2d 5h". */
export function formatUptime(sec: number): string {
  if (sec < 60) {
    return `${Math.floor(sec)}s`;
  }
  const minutes = Math.floor(sec / 60);
  if (minutes < 60) {
    return `${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours}h ${minutes % 60}m`;
  }
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

/** Bytes as a compact 5x8-friendly amount: "512M" or "7.8G". */
export function formatRam(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)}G`;
  }
  return `${Math.round(bytes / (1024 * 1024))}M`;
}

/** The signature line's color for the "mistral" part: warm orange. */
export const MISTRAL_ORANGE = 0xffa500;

/** The status keys' color: the header's house blue (title, lines). */
export const KEY_BLUE = 0x075078;

/**
 * The Pi's LAN IPv4: the first non-internal IPv4 address across all
 * interfaces (the Pi has exactly one, wired or wifi). null when there
 * is none - a missing value, not an error.
 */
export function readIp(
  interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces()
): string | null {
  for (const infos of Object.values(interfaces ?? {})) {
    for (const info of infos ?? []) {
      if (info.family === "IPv4" && !info.internal) {
        return info.address;
      }
    }
  }
  return null;
}

/**
 * The snapshot the module draws; reads the system directly on the Pi. The
 * token ledger (issue #47) is the file MistralClient.chat() writes - the
 * same file /api/status serves; a missing or broken ledger is null/0, a
 * value, not an error.
 */
export function readStatusSnapshot(tokensFile: string = MISTRAL_TOKENS_FILE): StatusSnapshot {
  const ramTotal = os.totalmem();
  const ledger = readTokenLedger(tokensFile);
  return {
    version: readVersion(ROOT_PACKAGE_JSON),
    hostname: os.hostname(),
    ip: readIp(),
    osName: os.type(),
    osVersion: os.release(),
    uptimeSec: Math.floor(process.uptime()),
    cpuTemp: readCpuTemp(),
    ramUsed: ramTotal - os.freemem(),
    ramTotal,
    mistralConfigured: Boolean(process.env.MISTRAL_API_KEY),
    mistralTokensToday: ledger ? (ledger.byDay[tokenDayKey(new Date())]?.total ?? 0) : null,
    mistralTokensTotal: ledger ? ledger.total : null,
  };
}

/**
 * StatusModule: the version centered on top in spleen-6x12 (the middle
 * size), below it the 5x8 lines hostname, IP, OS, CPU temperature, RAM,
 * the host process uptime and - with a configured Mistral key - the
 * token consumption - the keys in the header's house blue, the values
 * in white. The credits ("by falsanu with a lot of help by
 * mistral", the mistral part in warm orange) are not part of the
 * content area: the module draws them into the reserved footer strip
 * via drawFooter, so the Core hands the strip over when no news ticker
 * is configured for the route (NEWS_FOOTER_STATUS wins).
 * Static content at the default 1 Hz - no FRAME_MS entry needed.
 */
export class StatusModule implements Module {
  readonly name = "status";
  private versionFont: FontInstance;
  private textFont: FontInstance;
  private smallFont: FontInstance;
  private snapshot: () => StatusSnapshot;

  constructor(
    fonts: { versionFont: FontInstance; textFont: FontInstance; smallFont: FontInstance },
    snapshot?: () => StatusSnapshot
  ) {
    this.versionFont = fonts.versionFont;
    this.textFont = fonts.textFont;
    this.smallFont = fonts.smallFont;
    this.snapshot = snapshot ?? readStatusSnapshot;
  }

  start(): void {}

  draw(renderer: Renderer, area: DrawArea): void {
    renderer.fgColor(0xffffff);
    const status = this.snapshot();
    const maxWidth = area.width - 4;

    // the version line: centered in spleen-6x12, degrading to 5x8 when
    // too wide for the area (the wordoftheday pattern)
    const versionText = `Uschi v${status.version ?? "---"}`;
    const versionFont =
      this.versionFont.stringWidth(versionText) <= maxWidth ? this.versionFont : this.textFont;
    renderer.font(versionFont).drawText(
      versionText,
      area.x + 2 + Math.max(0, Math.floor((maxWidth - versionFont.stringWidth(versionText)) / 2)),
      area.y
    );

    // the seven 5x8 lines: key segment in house blue, value in white
    let y = area.y + versionFont.height() + 3;
    for (const entry of statusEntries(status)) {
      renderer.font(this.textFont);
      renderer.fgColor(KEY_BLUE);
      renderer.drawText(entry.key, area.x + 2, y);
      renderer.fgColor(0xffffff);
      renderer.drawText(entry.value, area.x + 2 + this.textFont.stringWidth(entry.key), y);
      y += this.textFont.height() + 2;
    }
  }

  /** The credits in the reserved footer strip; "mistral" in warm orange. */
  drawFooter(renderer: Renderer, x: number, y: number, width: number): void {
    renderer.font(this.smallFont);
    const byline = "by falsanu with a lot of help by ";
    const bylineWidth = this.smallFont.stringWidth(byline);
    const mistral = "mistral";
    const totalWidth = bylineWidth + this.smallFont.stringWidth(mistral);
    const startX = x + Math.max(0, Math.floor((width - totalWidth) / 2));
    renderer.fgColor(0xffffff);
    renderer.drawText(byline, startX, y);
    renderer.fgColor(MISTRAL_ORANGE);
    renderer.drawText(mistral, startX + bylineWidth, y);
    // back to white: whatever draws next keeps its color contract
    renderer.fgColor(0xffffff);
  }
}

/** One status line as its two color segments: key ("Host: ") and value. */
export interface StatusEntry {
  key: string;
  value: string;
}

/**
 * The 5x8 lines below the version; "---" wherever a value is missing. The
 * node version is served by /api/status, not drawn here. The seventh
 * line, the Mistral token consumption (issue #47), exists only when
 * MISTRAL_API_KEY is configured - without a key no tokens are ever
 * counted and the line would only ever show dashes.
 */
export function statusEntries(status: StatusSnapshot): StatusEntry[] {
  const host = status.hostname ?? "---";
  const ip = status.ip ?? "---";
  const osText = [status.osName, status.osVersion].every(Boolean)
    ? `${status.osName} ${status.osVersion}`
    : (status.osName ?? status.osVersion ?? "---");
  const cpu = status.cpuTemp === null ? "---" : `${status.cpuTemp.toFixed(1)}°C`;
  const ram =
    status.ramTotal > 0
      ? `${formatRam(status.ramUsed)}/${formatRam(status.ramTotal)}`
      : "---";
  const entries: StatusEntry[] = [
    { key: "Host: ", value: host },
    { key: "IP: ", value: ip },
    { key: "OS: ", value: osText },
    { key: "CPU: ", value: cpu },
    { key: "RAM: ", value: ram },
    { key: "Up: ", value: formatUptime(status.uptimeSec) },
  ];
  if (status.mistralConfigured) {
    const tokens =
      status.mistralTokensToday === null || status.mistralTokensTotal === null
        ? "---"
        : `${status.mistralTokensToday} / ${status.mistralTokensTotal}`;
    entries.push({ key: "Tokens: ", value: tokens });
  }
  return entries;
}

/** The status lines as plain strings (key + value), for logging and tests. */
export function statusLines(status: StatusSnapshot): string[] {
  return statusEntries(status).map((entry) => entry.key + entry.value);
}
