import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  readSystemStatus,
  readVersion,
  readCpuTemp,
  ROOT_PACKAGE_JSON,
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

describe("readSystemStatus", () => {
  it("assembles the full /api/status payload", () => {
    const packageJsonFile = path.join(
      os.tmpdir(),
      `uschi-status-${Math.random().toString(36).slice(2)}.json`
    );
    fs.writeFileSync(packageJsonFile, JSON.stringify({ version: "3.2.1" }));
    try {
      const status = readSystemStatus({
        packageJsonFile,
        thermalRoot: path.join(os.tmpdir(), "uschi-no-thermal"),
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
    } finally {
      fs.rmSync(packageJsonFile, { force: true });
    }
  });
});
