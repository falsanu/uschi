import { describe, expect, it, beforeEach, afterEach } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { MemoryRenderer, Renderer } from "@uschi/renderer";
import {
  StatusModule,
  statusLines,
  readStatusSnapshot,
  readCpuTemp,
  readVersion,
  readIp,
  formatUptime,
  formatRam,
  MISTRAL_ORANGE,
  KEY_BLUE,
  StatusSnapshot,
} from "../src/modules/status";

// 6x12 for the version line, 5x8 for the status lines, 4x6 for the
// signature (fake metrics)
const versionFont = { stringWidth: (t: string) => t.length * 6, height: () => 12 };
const textFont = { stringWidth: (t: string) => t.length * 5, height: () => 8 };
const smallFont = { stringWidth: (t: string) => t.length * 4, height: () => 6 };

// the content area of the rig: header 24, footer 10, padding 3 + 3
const area = { x: 3, y: 27, width: 186, height: 88 };

function snapshot(overrides: Partial<StatusSnapshot> = {}): StatusSnapshot {
  return {
    version: "1.0.0",
    hostname: "klaus",
    ip: "192.168.178.26",
    nodeVersion: "v26.6.0",
    osName: "Linux",
    osVersion: "6.6.51",
    uptimeSec: 12345,
    cpuTemp: 47.3,
    ramUsed: 1024 * 1024 * 1024,
    ramTotal: 8 * 1024 * 1024 * 1024,
    mistralConfigured: false,
    mistralTokensToday: null,
    mistralTokensTotal: null,
    ...overrides,
  };
}

/** Records drawText with the fg color active at the time of the call. */
class ColorRecordingRenderer extends MemoryRenderer {
  readonly colorTextOps: Array<{ text: string; fg: number }> = [];

  drawText(text: string, x: number, y: number): Renderer {
    this.colorTextOps.push({ text, fg: this.readFgColor() });
    return super.drawText(text, x, y);
  }
}

describe("statusLines", () => {
  it("renders all seven lines from a full snapshot", () => {
    expect(statusLines(snapshot())).toEqual([
      "Host: klaus",
      "IP: 192.168.178.26",
      "Node: v26.6.0",
      "OS: Linux 6.6.51",
      "CPU: 47.3°C",
      "RAM: 1.0G/8.0G",
      "Up: 3h 25m",
    ]);
  });

  it("shows --- wherever sensor data is missing", () => {
    const lines = statusLines(
      snapshot({ version: null, hostname: null, ip: null, cpuTemp: null, osName: null, osVersion: null })
    );
    expect(lines).toEqual([
      "Host: ---",
      "IP: ---",
      "Node: v26.6.0",
      "OS: ---",
      "CPU: ---",
      "RAM: 1.0G/8.0G",
      "Up: 3h 25m",
    ]);
  });

  it("shows the OS name alone when only the release is missing", () => {
    expect(statusLines(snapshot({ osVersion: null }))[3]).toBe("OS: Linux");
  });

  it("appends the Tokens line only when a Mistral key is configured", () => {
    const withTokens = statusLines(
      snapshot({ mistralConfigured: true, mistralTokensToday: 120, mistralTokensTotal: 340 })
    );
    expect(withTokens).toHaveLength(8);
    expect(withTokens[7]).toBe("Tokens: 120 / 340");
    // without a key the line is gone, not dashed
    expect(statusLines(snapshot())).toHaveLength(7);
  });

  it("shows --- in the Tokens line while no ledger exists", () => {
    expect(
      statusLines(snapshot({ mistralConfigured: true, mistralTokensToday: null, mistralTokensTotal: null }))[7]
    ).toBe("Tokens: ---");
  });

  it("counts today from 0 when the ledger exists but has no entry today", () => {
    expect(
      statusLines(snapshot({ mistralConfigured: true, mistralTokensToday: 0, mistralTokensTotal: 340 }))[7]
    ).toBe("Tokens: 0 / 340");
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

describe("readIp", () => {
  it("returns the first non-internal IPv4 across all interfaces", () => {
    const interfaces = {
      lo: [{ family: "IPv4", internal: true, address: "127.0.0.1" }],
      eth0: [
        { family: "IPv6", internal: false, address: "fe80::1" },
        { family: "IPv4", internal: false, address: "192.168.178.26" },
      ],
    } as unknown as NodeJS.Dict<os.NetworkInterfaceInfo[]>;
    expect(readIp(interfaces)).toBe("192.168.178.26");
  });

  it("returns null when there is no non-internal IPv4", () => {
    expect(readIp({})).toBeNull();
    const loopbackOnly = {
      lo: [{ family: "IPv4", internal: true, address: "127.0.0.1" }],
    } as unknown as NodeJS.Dict<os.NetworkInterfaceInfo[]>;
    expect(readIp(loopbackOnly)).toBeNull();
  });
});

describe("StatusModule layout", () => {
  it("draws the version centered on top, the seven key/value lines below", () => {
    const module = new StatusModule(
      { versionFont, textFont, smallFont },
      () => snapshot()
    );
    const renderer = new MemoryRenderer();
    module.draw(renderer, area);

    // the version line: "Uschi v1.0.0" = 12 chars * 6 px = 72 px,
    // centered in the 182 px content width: x = 3 + 2 + (182 - 72) / 2 = 60
    expect(renderer.textOps[0]).toEqual({ text: "Uschi v1.0.0", x: 60, y: 27 });
    // the seven status lines as key/value segments, 10 px pitch
    const segments = renderer.textOps.slice(1);
    expect(segments.length).toBe(14); // 7 lines * 2 segments
    const lines = statusLines(snapshot());
    for (let i = 0; i < 7; i++) {
      const key = segments[2 * i];
      const value = segments[2 * i + 1];
      expect(key.y).toBe(42 + 10 * i);
      expect(key.x).toBe(5); // area.x + 2
      expect(`${key.text}${value.text}`).toBe(lines[i]);
      expect(value.x).toBe(5 + key.text.length * 5); // 5 px per char
    }
  });

  it("draws the credits centered into the footer strip, mistral in orange", () => {
    const module = new StatusModule(
      { versionFont, textFont, smallFont },
      () => snapshot()
    );
    const renderer = new MemoryRenderer();
    // the strip the Core hands over: x/y/width as in display/src/index.ts
    module.drawFooter(renderer, 3, 120, 186);

    // 40 chars * 4 px = 160 px, centered in the 186 px strip
    expect(renderer.textOps[0]).toEqual({
      text: "by falsanu with a lot of help by ",
      x: 16, // 3 + (186 - 160) / 2
      y: 120,
    });
    expect(renderer.textOps[1]).toEqual({ text: "mistral", x: 148, y: 120 });
  });

  it("colors the keys in the house blue, the values white, mistral orange", () => {
    const module = new StatusModule(
      { versionFont, textFont, smallFont },
      () => snapshot()
    );
    const renderer = new ColorRecordingRenderer();
    module.draw(renderer, area);
    module.drawFooter(renderer, 3, 120, 186);

    for (const op of renderer.colorTextOps) {
      if (op.text.endsWith(": ")) {
        expect(op.fg).toBe(KEY_BLUE); // the key segments
      } else if (op.text === "mistral") {
        expect(op.fg).toBe(MISTRAL_ORANGE);
      } else {
        expect(op.fg).toBe(0xffffff); // version, values, byline
      }
    }
    // reset after the orange segment: the next draw keeps its contract
    expect(renderer.readFgColor()).toBe(0xffffff);
  });

  it("degrades the version line to 5x8 when 6x12 would overflow the area", () => {
    const narrow = { ...area, width: 40 };
    const module = new StatusModule(
      { versionFont, textFont, smallFont },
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
      { versionFont, textFont, smallFont },
      () => snapshot({ version: null, cpuTemp: null })
    );
    const renderer = new MemoryRenderer();
    module.draw(renderer, area);
    expect(renderer.textOps[0]?.text).toBe("Uschi v---");
    expect(renderer.textOps.map((op) => op.text)).toContain("---"); // CPU value
  });

  it("implements the Module interface (start/draw, static 1 Hz content)", () => {
    const module = new StatusModule({ versionFont, textFont, smallFont }, () => snapshot());
    expect(module.name).toBe("status");
    expect(() => module.start()).not.toThrow();
  });
});

describe("readStatusSnapshot (Mistral token fields, issue #47)", () => {
  let dir: string;
  let savedKey: string | undefined;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "uschi-status-tokens-"));
    savedKey = process.env.MISTRAL_API_KEY;
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    if (savedKey === undefined) {
      delete process.env.MISTRAL_API_KEY;
    } else {
      process.env.MISTRAL_API_KEY = savedKey;
    }
  });

  it("reads today and total from the ledger file", () => {
    process.env.MISTRAL_API_KEY = "key";
    const file = path.join(dir, "mistral-tokens.json");
    const today = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const key = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
    fs.writeFileSync(
      file,
      JSON.stringify({
        total: 350,
        byDay: { [key]: { prompt: 100, completion: 20, total: 120 } },
      })
    );
    const status = readStatusSnapshot(file);
    expect(status.mistralConfigured).toBe(true);
    expect(status.mistralTokensToday).toBe(120);
    expect(status.mistralTokensTotal).toBe(350);
  });

  it("is null without a ledger and not configured without a key", () => {
    delete process.env.MISTRAL_API_KEY;
    const status = readStatusSnapshot(path.join(dir, "missing.json"));
    expect(status.mistralConfigured).toBe(false);
    expect(status.mistralTokensToday).toBeNull();
    expect(status.mistralTokensTotal).toBeNull();
  });
});
