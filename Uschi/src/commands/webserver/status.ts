import * as fs from "fs";
import * as os from "os";
import * as path from "path";

/**
 * GET /api/status (issue #44): the single source of truth for the Uschi
 * version and the Pi's system state. The version comes from the root
 * package.json (the only file that ever gets bumped, ADR-0004); every
 * sensor read is guarded - a missing value is null, the endpoint never
 * throws (ADR-0001). Since #47 the payload also carries the Mistral
 * token consumption: the ledger file the display child's MistralClient
 * writes, read here at request time (nulls when no call has been made
 * yet).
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
  mistralTokensToday: number | null;
  mistralTokensTotal: number | null;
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

/**
 * The Mistral token ledger (issue #47): written by the display child's
 * MistralClient.chat() into the deploy-excluded data/ directory (the
 * tasks store resolution), read here and by the display status module.
 */
export const MISTRAL_TOKENS_FILE = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "..",
  "data",
  "mistral-tokens.json"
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

/** "YYYY-MM-DD" of a moment in the host's local time - the day a user means. */
function dayKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Today's and the lifetime Mistral token totals from the ledger file.
 * Both null when the file is missing or broken (no LLM call has happened
 * yet, or counting never got to write) - a value, not an error.
 */
export function readMistralTokens(tokensFile?: string): {
  today: number | null;
  total: number | null;
} {
  try {
    const ledger: any = JSON.parse(fs.readFileSync(tokensFile ?? MISTRAL_TOKENS_FILE, "utf8"));
    if (
      !ledger ||
      typeof ledger !== "object" ||
      typeof ledger.total !== "number" ||
      !ledger.byDay ||
      typeof ledger.byDay !== "object"
    ) {
      return { today: null, total: null }; // not a ledger: wrong shape counts as broken
    }
    const total = Number(ledger.total);
    const today = Number(ledger.byDay?.[dayKey(new Date())]?.total);
    return {
      today: Number.isFinite(today) && today >= 0 ? today : 0,
      total: Number.isFinite(total) && total >= 0 ? total : 0,
    };
  } catch {
    return { today: null, total: null };
  }
}

/** The full status snapshot; paths are injectable for tests. */
export function readSystemStatus(options?: {
  packageJsonFile?: string;
  thermalRoot?: string;
  tokensFile?: string;
}): SystemStatus {
  const ramTotal = os.totalmem();
  const tokens = readMistralTokens(options?.tokensFile);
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
    mistralTokensToday: tokens.today,
    mistralTokensTotal: tokens.total,
  };
}
