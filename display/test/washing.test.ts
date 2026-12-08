import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import {
  WashingModule,
  WashingClient,
  WashingSnapshot,
  programDisplayName,
} from "../src/modules/washing";

const font = { stringWidth: (t: string) => t.length * 5, height: () => 8 };
const smallFont = { stringWidth: (t: string) => t.length * 4, height: () => 6 };
const area = { x: 3, y: 27, width: 186, height: 82 };
const ICON_INDENT = 28 + 4; // pixel-art icon + gap

/** Injectable fake Home Connect: everything is settable per test. */
class FakeClient implements WashingClient {
  snap: WashingSnapshot | Error = runningSnapshot();
  listener: ((state: WashingSnapshot) => void) | null = null;
  closed = false;

  async snapshot(): Promise<WashingSnapshot> {
    if (this.snap instanceof Error) {
      throw this.snap;
    }
    return this.snap;
  }

  listen(onState: (state: WashingSnapshot) => void): void {
    this.listener = onState;
  }

  close(): void {
    this.closed = true;
  }

  /** Feeds one event through the listen callback, like the SSE stream would. */
  emit(state: WashingSnapshot): void {
    this.listener?.(state);
  }
}

function runningSnapshot(overrides: Partial<WashingSnapshot> = {}): WashingSnapshot {
  return {
    cloudOnline: true,
    applianceOnline: true,
    operationState: "Run",
    programKey: "LaundryCare.Washer.Program.Cotton",
    progressPercent: 40,
    remainingSeconds: 42 * 60,
    ...overrides,
  };
}

/** Builds a started module; every started module is stopped after its test. */
const started: WashingModule[] = [];
async function startModule(client: FakeClient): Promise<WashingModule> {
  const module = new WashingModule(client, { textFont: font, smallFont });
  await module.start();
  started.push(module);
  return module;
}

afterEach(() => {
  while (started.length) {
    started.pop()?.stop();
  }
  vi.useRealTimers();
});

describe("programDisplayName", () => {
  it("maps the common washer programs to German", () => {
    expect(programDisplayName("LaundryCare.Washer.Program.Cotton")).toBe("Baumwolle");
    expect(programDisplayName("LaundryCare.Washer.Program.Synthetic")).toBe("Pflegeleicht");
    expect(programDisplayName("LaundryCare.Washer.Program.SpinDrain")).toBe(
      "Schleudern/Abpumpen"
    );
  });

  it("falls back to the key without its prefixes for unknown programs", () => {
    expect(programDisplayName("LaundryCare.Washer.Program.Express20")).toBe("Express20");
    expect(programDisplayName("LaundryCare.Dryer.Program.SuperDry")).toBe("SuperDry");
    expect(programDisplayName("LaundryCare.Washer.Program.Cotton.Eco4060")).toBe("Eco 40/60");
  });
});

describe("WashingModule", () => {
  it("draws a running program: status, program, percent, remaining time, icon", async () => {
    const client = new FakeClient();
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);

    const drawn = renderer.textOps.map((op) => op.text);
    expect(drawn).toContain("Wäscht…");
    expect(drawn).toContain("Baumwolle");
    expect(drawn).toContain("40 %");
    expect(drawn).toContain("Rest 42 min");
    // the icon indents the text block (28 px icon + 4 px gap)
    expect(renderer.textOps[0].x).toBe(area.x + ICON_INDENT);
  });

  it("shows the phase in the status line and the options as detail line", async () => {
    const client = new FakeClient();
    client.snap = runningSnapshot({
      temperatureC: 30,
      spinRpm: 1400,
      processPhase: "Rinsing",
    });
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    const drawn = renderer.textOps.map((op) => op.text);
    expect(drawn).toContain("Wäscht • Spülen");
    expect(drawn).toContain("30° • 1400 U/min");
    expect(drawn).toContain("Rest 42 min");
  });

  it("falls back to the raw phase name for unknown phases", async () => {
    const client = new FakeClient();
    client.snap = runningSnapshot({ processPhase: "MysteryPhase" });
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).toContain("Wäscht • MysteryPhase");
  });

  it("omits the detail line when the program has no temperature or spin speed", async () => {
    const client = new FakeClient();
    client.snap = runningSnapshot({
      temperatureC: undefined,
      spinRpm: undefined,
    });
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    const drawn = renderer.textOps.map((op) => op.text);
    expect(drawn).toContain("Wäscht…");
    expect(drawn.find((text) => text.includes("U/min"))).toBeUndefined();
  });

  it("shows the German status text per OperationState", async () => {
    const cases: Array<[string, string]> = [
      ["Pause", "Pausiert"],
      ["DelayedStart", "Start geplant"],
      ["Aborting", "Bricht ab…"],
      ["ActionRequired", "Bitte nachsehen!"],
      ["Error", "Fehler"],
      ["Finished", "Fertig"],
    ];
    for (const [state, text] of cases) {
      const client = new FakeClient();
      client.snap = runningSnapshot({ operationState: state, remainingSeconds: 15 * 60 });
      const module = await startModule(client);
      const renderer = new MemoryRenderer();
      module.draw(renderer, area as any);
      expect(renderer.textOps.map((op) => op.text)).toContain(text);
    }
  });

  it("says Start in X min while the start is delayed", async () => {
    const client = new FakeClient();
    client.snap = runningSnapshot({ operationState: "DelayedStart", remainingSeconds: 42 * 60 });
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).toContain("Start in 42 min");
  });

  it("takes a rotation slot while running, but not on Inactive/Ready/off", async () => {
    const client = new FakeClient();
    const module = await startModule(client);
    expect(module.active()).toBe(true);

    client.emit(runningSnapshot({ operationState: "Ready" }));
    expect(module.active()).toBe(false);

    client.emit(runningSnapshot({ operationState: "Inactive" }));
    expect(module.active()).toBe(false);

    // the machine off (DISCONNECTED): no slot
    client.emit(runningSnapshot({ applianceOnline: false }));
    expect(module.active()).toBe(false);
  });

  it("keeps the slot for ActionRequired and Error states", async () => {
    const client = new FakeClient();
    const module = await startModule(client);
    client.emit(runningSnapshot({ operationState: "ActionRequired" }));
    expect(module.active()).toBe(true);
    client.emit(runningSnapshot({ operationState: "Error" }));
    expect(module.active()).toBe(true);
  });

  it("keeps the slot 30 min after Finished, then leaves the rotation", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(0);
    const client = new FakeClient();
    const module = await startModule(client);
    expect(module.active()).toBe(true);

    client.emit(runningSnapshot({ operationState: "Finished", progressPercent: 100 }));
    expect(module.active()).toBe(true);

    vi.setSystemTime(29 * 60 * 1000);
    expect(module.active()).toBe(true);

    vi.setSystemTime(31 * 60 * 1000);
    expect(module.active()).toBe(false);
  });

  it("shows the idle line when the machine is off or ready, centered in small font", async () => {
    const client = new FakeClient();
    client.snap = runningSnapshot({ applianceOnline: false });
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    const idle = "Waschmaschine • offline";
    expect(renderer.textOps.map((op) => op.text)).toContain(idle);
    expect(renderer.textOps[0].x).toBe(
      area.x + Math.floor((area.width - smallFont.stringWidth(idle)) / 2)
    );

    client.emit(runningSnapshot({ operationState: "Ready" }));
    const readyRenderer = new MemoryRenderer();
    module.draw(readyRenderer, area as any);
    expect(readyRenderer.textOps.map((op) => op.text)).toContain("Waschmaschine • bereit");
  });

  it("keeps the last data when the cloud is unreachable, marked offline", async () => {
    const client = new FakeClient();
    const module = await startModule(client);
    // the stream reports cloudOnline: false (e.g. the BSH API is down)
    client.emit(runningSnapshot({ cloudOnline: false }));
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    const drawn = renderer.textOps.map((op) => op.text);
    expect(drawn).toContain("Home Connect offline");
    // last data kept: program and remaining time stay on the panel
    expect(drawn).toContain("Baumwolle");
    expect(drawn).toContain("Rest 42 min");
    // a stale program still takes the slot (ADR-0001: keep last data)
    expect(module.active()).toBe(true);
  });

  it("survives a failing initial snapshot and fills in via the stream", async () => {
    const client = new FakeClient();
    client.snap = new Error("home connect down");
    const module = await startModule(client); // must not throw
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).toContain("Waschmaschine • offline");

    // the stream recovers later
    client.emit(runningSnapshot());
    const recovered = new MemoryRenderer();
    module.draw(recovered, area as any);
    expect(recovered.textOps.map((op) => op.text)).toContain("Wäscht…");
  });

  it("counts the remaining time down locally between events (Auto-Counting)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(0);
    const client = new FakeClient();
    client.snap = runningSnapshot({ remainingSeconds: 120 }); // 2 min
    const module = await startModule(client);
    const drawn = () => {
      const renderer = new MemoryRenderer();
      module.draw(renderer, area as any);
      return renderer.textOps.map((op) => op.text).find((text) => text.startsWith("Rest"));
    };
    expect(drawn()).toBe("Rest 2 min");
    vi.setSystemTime(60 * 1000);
    expect(drawn()).toBe("Rest 1 min");
    vi.setSystemTime(130 * 1000);
    expect(drawn()).toBe("Rest 0 min"); // clamped at zero
  });

  it("freezes the countdown on Pause", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(0);
    const client = new FakeClient();
    client.snap = runningSnapshot({ remainingSeconds: 120 });
    const module = await startModule(client);
    const drawn = () => {
      const renderer = new MemoryRenderer();
      module.draw(renderer, area as any);
      return renderer.textOps.map((op) => op.text).find((text) => text.startsWith("Rest"));
    };
    vi.setSystemTime(30 * 1000);
    client.emit(runningSnapshot({ operationState: "Pause", remainingSeconds: 60 }));
    vi.setSystemTime(30 * 1000 + 10 * 60 * 1000); // ten minutes later
    expect(drawn()).toBe("Rest 1 min"); // frozen at the last event value
  });

  it("scrolls long program names one char per second of wall clock", async () => {
    const client = new FakeClient();
    client.snap = runningSnapshot({
      programKey: "LaundryCare.Washer.Program.EinSehrLangesProgrammDessenNameNichtPasst",
    });
    const module = await startModule(client);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const drawn = () => {
        const renderer = new MemoryRenderer();
        module.draw(renderer, area as any);
        return renderer.textOps.map((op) => op.text)[1];
      };
      vi.setSystemTime(0);
      const first = drawn();
      expect(first.length).toBeLessThanOrEqual(30); // 154px / 5px per char
      vi.setSystemTime(500);
      expect(drawn()).toBe(first); // no step yet
      vi.setSystemTime(1000);
      expect(drawn()).not.toBe(first); // one second: one char further
    } finally {
      vi.useRealTimers();
    }
  });

  it("falls back to Unbekanntes Programm when the active program has no key", async () => {
    const client = new FakeClient();
    client.snap = runningSnapshot({ programKey: undefined });
    const module = await startModule(client);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).toContain("Unbekanntes Programm");
  });

  it("closes the client on stop", async () => {
    const client = new FakeClient();
    const module = await startModule(client);
    module.stop();
    expect(client.closed).toBe(true);
  });
});
