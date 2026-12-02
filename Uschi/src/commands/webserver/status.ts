import * as fs from "fs";
import * as os from "os";
import * as path from "path";

/**
 * GET /api/status (issue #44): the single source of truth for the Uschi
 * version and the Pi's system state. The version comes from the root
 * package.json (the only file that ever gets bumped, ADR-0004); every
 * sensor read is guarded - a missing value is null, the endpoint never
 * throws (ADR-0001).
 */

export interface SystemStatus {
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
 * The root package.json: import.meta.dirname at runtime is
 * Uschi/dist/commands/webserver, up 4 = install root (the same
 * resolution as the tasks store).
 */
export const ROOT_PACKAGE_JSON = path.resolve(
  import.meta.dirname,
  "..",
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

/** The full status snapshot; paths are injectable for tests. */
export function readSystemStatus(options?: {
  packageJsonFile?: string;
  thermalRoot?: string;
}): SystemStatus {
  const ramTotal = os.totalmem();
  return {
    version: readVersion(options?.packageJsonFile ?? ROOT_PACKAGE_JSON),
    hostname: os.hostname(),
    nodeVersion: process.version,
    osName: os.type(),
    osVersion: os.release(),
    uptimeSec: Math.floor(process.uptime()),
    cpuTemp: readCpuTemp(options?.thermalRoot),
    ramUsed: ramTotal - os.freemem(),
    ramTotal,
  };
}
