import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";

/**
 * Status module (issue #44): the Uschi version prominent on the matrix,
 * below it the Pi's system state in 5x8 lines. No fetch - the display
 * child reads the system directly; the /api/status endpoint of the Core
 * serves the same data to the frontends.
 *
 * Guards per ADR-0001: every read is wrapped, a missing value becomes
 * "---" on the panel, never a throw that could kill the display child.
 */

export interface StatusSnapshot {
  version: string | null;
  hostname: string | null;
  nodeVersion: string | null;
  osName: string | null;
  osVersion: string | null;
  uptimeSec: number;
  cpuTemp: number | null;
  ramUsed: number;
  ramTotal: number;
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

/** The snapshot the module draws; reads the system directly on the Pi. */
export function readStatusSnapshot(): StatusSnapshot {
  const ramTotal = os.totalmem();
  return {
    version: readVersion(ROOT_PACKAGE_JSON),
    hostname: os.hostname(),
    nodeVersion: process.version,
    osName: os.type(),
    osVersion: os.release(),
    uptimeSec: Math.floor(process.uptime()),
    cpuTemp: readCpuTemp(),
    ramUsed: ramTotal - os.freemem(),
    ramTotal,
  };
}

/**
 * StatusModule: the version centered on top in spleen-6x12 (the middle
 * size), below it the 5x8 lines hostname, node, OS, CPU temperature,
 * RAM and the host process uptime. Static content at the default 1 Hz -
 * no FRAME_MS entry needed.
 */
export class StatusModule implements Module {
  readonly name = "status";
  private versionFont: FontInstance;
  private textFont: FontInstance;
  private snapshot: () => StatusSnapshot;

  constructor(
    fonts: { versionFont: FontInstance; textFont: FontInstance },
    snapshot?: () => StatusSnapshot
  ) {
    this.versionFont = fonts.versionFont;
    this.textFont = fonts.textFont;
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

    let y = area.y + versionFont.height() + 3;
    for (const line of statusLines(status)) {
      renderer.font(this.textFont).drawText(line, area.x + 2, y);
      y += this.textFont.height() + 2;
    }
  }
}

/** The 5x8 lines below the version; "---" wherever a value is missing. */
export function statusLines(status: StatusSnapshot): string[] {
  const host = status.hostname ?? "---";
  const node = status.nodeVersion ?? "---";
  const osText = [status.osName, status.osVersion].every(Boolean)
    ? `${status.osName} ${status.osVersion}`
    : (status.osName ?? status.osVersion ?? "---");
  const cpu = status.cpuTemp === null ? "---" : `${status.cpuTemp.toFixed(1)}°C`;
  const ram =
    status.ramTotal > 0
      ? `${formatRam(status.ramUsed)}/${formatRam(status.ramTotal)}`
      : "---";
  return [
    `Host: ${host}`,
    `Node: ${node}`,
    `OS: ${osText}`,
    `CPU: ${cpu}`,
    `RAM: ${ram}`,
    `Up: ${formatUptime(status.uptimeSec)}`,
  ];
}
