import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  readSystemStatus,
  readVersion,
  readCpuTemp,
  readMistralTokens,
  ROOT_PACKAGE_JSON,
  MISTRAL_TOKENS_FILE,
} from "../../../src/commands/webserver/status";

describe("readVersion", () => {
  let file: string;

  beforeEach(() => {
    file = path.join(os.tmpdir(), `uschi-version-${Math.random().toString(36).slice(2)}.json`);
  });

  afterEach(() => {
    fs.rmSync(file, { force: true });
  });

  it("reads the version field of a package.json", () => {
    fs.writeFileSync(file, JSON.stringify({ name: "x", version: "9.9.9-test" }));
    expect(readVersion(file)).toBe("9.9.9-test");
  });

  it("returns null for a missing, broken or version-less file", () => {
    expect(readVersion(path.join(file, "nope.json"))).toBeNull();
    fs.writeFileSync(file, "{ not json");
    expect(readVersion(file)).toBeNull();
    fs.writeFileSync(file, JSON.stringify({ name: "x" }));
    expect(readVersion(file)).toBeNull();
  });

  it("resolves the root package.json of the repo and reports its version", () => {
    // the single source of truth (ADR-0004): the endpoint reads this file
    expect(ROOT_PACKAGE_JSON.endsWith("package.json")).toBe(true);
    const root = JSON.parse(fs.readFileSync(ROOT_PACKAGE_JSON, "utf8"));
    expect(readVersion(ROOT_PACKAGE_JSON)).toBe(root.version);
  });
});

describe("readCpuTemp", () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "uschi-thermal-"));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("parses the Pi's milli-degrees from thermal_zone*/temp", () => {
    fs.mkdirSync(path.join(dir, "thermal_zone0"));
    fs.writeFileSync(path.join(dir, "thermal_zone0", "temp"), "45678\n");
    expect(readCpuTemp(dir)).toBe(45.7);
  });

  it("skips zones that do not parse and returns null when none do", () => {
    fs.mkdirSync(path.join(dir, "thermal_zone0"));
    fs.writeFileSync(path.join(dir, "thermal_zone0", "temp"), "garbage");
    expect(readCpuTemp(dir)).toBeNull();
  });

  it("returns null when the thermal sysfs is missing (not a Pi)", () => {
    expect(readCpuTemp(path.join(dir, "does-not-exist"))).toBeNull();
  });
});

describe("readMistralTokens (issue #47)", () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "uschi-mistral-tokens-"));
    file = path.join(dir, "mistral-tokens.json");
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("resolves the ledger next to tasks.json in the deploy-excluded data/", () => {
    expect(MISTRAL_TOKENS_FILE.replace(/\\/g, "/")).toMatch(/\/data\/mistral-tokens\.json$/);
  });

  it("returns nulls for a missing or broken ledger", () => {
    expect(readMistralTokens(file)).toEqual({ today: null, total: null });
    fs.writeFileSync(file, "{ not json");
    expect(readMistralTokens(file)).toEqual({ today: null, total: null });
    fs.writeFileSync(file, JSON.stringify({ nope: true }));
    expect(readMistralTokens(file)).toEqual({ today: null, total: null });
  });

  it("reads today's entry and the lifetime total", () => {
    const pad = (n: number) => String(n).padStart(2, "0");
    const now = new Date();
    const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    fs.writeFileSync(
      file,
      JSON.stringify({
        total: 560,
        byDay: {
          "2026-12-03": { prompt: 200, completion: 40, total: 240 },
          [today]: { prompt: 250, completion: 70, total: 320 },
        },
      })
    );
    expect(readMistralTokens(file)).toEqual({ today: 320, total: 560 });
  });

  it("counts today as 0 when the ledger has no entry for today", () => {
    fs.writeFileSync(
      file,
      JSON.stringify({ total: 240, byDay: { "2000-01-02": { prompt: 200, completion: 40, total: 240 } } })
    );
    expect(readMistralTokens(file)).toEqual({ today: 0, total: 240 });
  });
});

describe("readSystemStatus", () => {
  it("assembles the full /api/status payload", () => {
    const packageJsonFile = path.join(
      os.tmpdir(),
      `uschi-status-${Math.random().toString(36).slice(2)}.json`
    );
    fs.writeFileSync(packageJsonFile, JSON.stringify({ version: "3.2.1" }));
    const tokensFile = path.join(
      os.tmpdir(),
      `uschi-status-tokens-${Math.random().toString(36).slice(2)}.json`
    );
    fs.writeFileSync(
      tokensFile,
      JSON.stringify({ total: 42, byDay: {} })
    );
    try {
      const status = readSystemStatus({
        packageJsonFile,
        thermalRoot: path.join(os.tmpdir(), "uschi-no-thermal"),
        tokensFile,
      });
      expect(status.version).toBe("3.2.1");
      expect(status.hostname).toBe(os.hostname());
      expect(status.nodeVersion).toBe(process.version);
      expect(status.osName).toBe(os.type());
      expect(status.osVersion).toBe(os.release());
      expect(status.uptimeSec).toBeGreaterThanOrEqual(0);
      expect(status.cpuTemp).toBeNull(); // the injected root has no sensor
      expect(status.ramTotal).toBe(os.totalmem());
      // freemem moves between calls: bound, not exact
      expect(status.ramUsed).toBeGreaterThan(0);
      expect(status.ramUsed).toBeLessThanOrEqual(status.ramTotal);
      expect(status.mistralTokensToday).toBe(0); // ledger without today entry
      expect(status.mistralTokensTotal).toBe(42);
    } finally {
      fs.rmSync(packageJsonFile, { force: true });
      fs.rmSync(tokensFile, { force: true });
    }
  });

  it("serves token nulls when no ledger exists yet", () => {
    const status = readSystemStatus({
      tokensFile: path.join(os.tmpdir(), "uschi-no-ledger.json"),
    });
    expect(status.mistralTokensToday).toBeNull();
    expect(status.mistralTokensTotal).toBeNull();
  });
});
