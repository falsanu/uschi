import { describe, expect, it, beforeEach, afterEach } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { MemoryRenderer } from "@uschi/renderer";
import {
  StatusModule,
  statusLines,
  readCpuTemp,
  readVersion,
  formatUptime,
  formatRam,
  StatusSnapshot,
} from "../src/modules/status";

// 6x12 for the version line, 5x8 for the status lines (fake metrics)
const versionFont = { stringWidth: (t: string) => t.length * 6, height: () => 12 };
const textFont = { stringWidth: (t: string) => t.length * 5, height: () => 8 };

// the content area of the rig: header 24, footer 10, padding 3 + 3
const area = { x: 3, y: 27, width: 186, height: 88 };

function snapshot(overrides: Partial<StatusSnapshot> = {}): StatusSnapshot {
  return {
    version: "1.0.0",
    hostname: "klaus",
    nodeVersion: "v26.6.0",
    osName: "Linux",
    osVersion: "6.6.51",
    uptimeSec: 12345,
    cpuTemp: 47.3,
    ramUsed: 1024 * 1024 * 1024,
    ramTotal: 8 * 1024 * 1024 * 1024,
    ...overrides,
  };
}

describe("statusLines", () => {
  it("renders all six lines from a full snapshot", () => {
    expect(statusLines(snapshot())).toEqual([
      "Host: klaus",
      "Node: v26.6.0",
      "OS: Linux 6.6.51",
      "CPU: 47.3°C",
      "RAM: 1.0G/8.0G",
      "Up: 3h 25m",
    ]);
  });

  it("shows --- wherever sensor data is missing", () => {
    const lines = statusLines(
      snapshot({ version: null, hostname: null, cpuTemp: null, osName: null, osVersion: null })
    );
    expect(lines).toEqual([
      "Host: ---",
      "Node: v26.6.0",
      "OS: ---",
      "CPU: ---",
      "RAM: 1.0G/8.0G",
      "Up: 3h 25m",
    ]);
  });

  it("shows the OS name alone when only the release is missing", () => {
    expect(statusLines(snapshot({ osVersion: null }))[2]).toBe("OS: Linux");
  });
});

describe("formatUptime", () => {
  it("formats seconds, minutes, hours and days", () => {
    expect(formatUptime(42)).toBe("42s");
    expect(formatUptime(600)).toBe("10m");
    expect(formatUptime(12345)).toBe("3h 25m");
    expect(formatUptime(90061)).toBe("1d 1h");
  });
});

describe("formatRam", () => {
  it("formats megabytes below and gigabytes above 1 GiB", () => {
    expect(formatRam(512 * 1024 * 1024)).toBe("512M");
    expect(formatRam(8 * 1024 * 1024 * 1024)).toBe("8.0G");
    expect(formatRam(1.5 * 1024 * 1024 * 1024)).toBe("1.5G");
  });
});

describe("readCpuTemp / readVersion (guarded system reads)", () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "uschi-status-"));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("reads the Pi's milli-degrees, null when the sysfs is missing", () => {
    fs.mkdirSync(path.join(dir, "thermal_zone0"));
    fs.writeFileSync(path.join(dir, "thermal_zone0", "temp"), "45000\n");
    expect(readCpuTemp(dir)).toBe(45.0);
    expect(readCpuTemp(path.join(dir, "missing"))).toBeNull();
  });

  it("reads the version from the root package.json, null when broken", () => {
    const file = path.join(dir, "package.json");
    expect(readVersion(file)).toBeNull();
    fs.writeFileSync(file, JSON.stringify({ version: "2.3.4" }));
    expect(readVersion(file)).toBe("2.3.4");
  });
});

describe("StatusModule layout", () => {
  it("draws the version centered on top, the six 5x8 lines below", () => {
    const module = new StatusModule(
      { versionFont, textFont },
      () => snapshot()
    );
    const renderer = new MemoryRenderer();
    module.draw(renderer, area);

    // the version line: "Uschi v1.0.0" = 12 chars * 6 px = 72 px,
    // centered in the 182 px content width: x = 3 + 2 + (182 - 72) / 2 = 60
    expect(renderer.textOps[0]).toEqual({ text: "Uschi v1.0.0", x: 60, y: 27 });
    // the six status lines start below the 12 px version line
    const lines = renderer.textOps.slice(1);
    expect(lines.map((op) => op.text)).toEqual(statusLines(snapshot()));
    expect(lines[0]?.y).toBe(27 + 12 + 3);
    expect(lines[1]?.y).toBe(27 + 12 + 3 + 10);
  });

  it("degrades the version line to 5x8 when 6x12 would overflow the area", () => {
    const narrow = { ...area, width: 40 };
    const module = new StatusModule(
      { versionFont, textFont },
      () => snapshot()
    );
    const renderer = new MemoryRenderer();
    module.draw(renderer, narrow);
    // "Uschi v1.0.0" at 5 px per char = 60 px > 36 px content width:
    // still drawn (clipped by the panel like every module), but in 5x8
    expect(renderer.textOps[0]?.text).toBe("Uschi v1.0.0");
    expect(renderer.textOps[1]?.y).toBe(27 + 8 + 3);
  });

  it("falls back to --- in the version line when the package.json is unreadable", () => {
    const module = new StatusModule(
      { versionFont, textFont },
      () => snapshot({ version: null, cpuTemp: null })
    );
    const renderer = new MemoryRenderer();
    module.draw(renderer, area);
    expect(renderer.textOps[0]?.text).toBe("Uschi v---");
    expect(renderer.textOps.map((op) => op.text)).toContain("CPU: ---");
  });

  it("implements the Module interface (start/draw, static 1 Hz content)", () => {
    const module = new StatusModule({ versionFont, textFont }, () => snapshot());
    expect(module.name).toBe("status");
    expect(() => module.start()).not.toThrow();
  });
});
