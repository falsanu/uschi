import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { RotationModule, RotationChild } from "../src/modules/rotation";
import { readHuds, findHud, hudFooterConfig, clampSeconds } from "../src/huds";
import { CustomHudModule } from "../src/modules/customhud";
import { ModuleDispatcher } from "../src/dispatcher";

const smallFont = { stringWidth: (t: string) => t.length * 4, height: () => 6 };
const area = { x: 3, y: 27, width: 186, height: 82 };

/** A drawn-counting fake module; optional active() or preferredFrameMs(). */
function makeModule(
  name: string,
  options: { active?: () => boolean; frameMs?: number } = {}
): any {
  const module: any = {
    name,
    drawn: 0,
    async start() {},
    stop() {},
    draw() {
      module.drawn++;
    },
  };
  if (options.active) {
    module.active = options.active;
  }
  if (options.frameMs) {
    module.preferredFrameMs = () => options.frameMs as number;
  }
  return module;
}

/** Writes a HUD file into the tmp dir (the tasks.test.ts pattern); removed after each test. */
const files: string[] = [];
function hudFile(content: unknown): string {
  const file = path.join(os.tmpdir(), `uschi-huds-${Math.random().toString(36).slice(2)}.json`);
  fs.writeFileSync(file, JSON.stringify(content), "utf-8");
  files.push(file);
  return file;
}

function rawHudFile(text: string): string {
  const file = path.join(os.tmpdir(), `uschi-huds-${Math.random().toString(36).slice(2)}.json`);
  fs.writeFileSync(file, text, "utf-8");
  files.push(file);
  return file;
}

afterEach(() => {
  while (files.length) {
    fs.rmSync(files.pop() as string, { force: true });
  }
});

describe("RotationModule per-child durations (#58)", () => {
  it("gives each child its own window: 10 s, 3 s, 10 s", async () => {
    const a = makeModule("a");
    const washing = makeModule("washing");
    const b = makeModule("b");
    const children: RotationChild[] = [
      { module: a, seconds: 10 },
      { module: washing, seconds: 3 },
      { module: b, seconds: 10 },
    ];
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(0);
      const rot = new RotationModule("test", children);
      await rot.start();
      const renderer = new MemoryRenderer();
      rot.draw(renderer, area as any);
      expect(a.drawn).toBe(1);

      vi.setSystemTime(9 * 1000 + 999);
      rot.draw(renderer, area as any);
      expect(washing.drawn).toBe(0); // still a

      vi.setSystemTime(10 * 1000);
      rot.draw(renderer, area as any); // the 3 s window
      expect(washing.drawn).toBe(1);

      vi.setSystemTime(13 * 1000);
      rot.draw(renderer, area as any);
      expect(b.drawn).toBe(1);

      vi.setSystemTime(23 * 1000); // 10+3+10 = one cycle: a again
      rot.draw(renderer, area as any);
      expect(a.drawn).toBe(3); // drawn at 0 s, 9.999 s and 23 s
    } finally {
      vi.useRealTimers();
    }
  });

  it("skips inactive children and their windows (ADR-0006)", async () => {
    const a = makeModule("a");
    const inactive = makeModule("inactive", { active: () => false });
    const b = makeModule("b");
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(0);
      const rot = new RotationModule(
        "test",
        [
          { module: a, seconds: 10 },
          { module: inactive, seconds: 3 },
          { module: b, seconds: 10 },
        ]
      );
      await rot.start();
      const renderer = new MemoryRenderer();
      rot.draw(renderer, area as any);
      vi.setSystemTime(10 * 1000); // the inactive 3 s window is skipped
      rot.draw(renderer, area as any);
      expect(b.drawn).toBe(1);
      expect(inactive.drawn).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("delegates preferredFrameMs to the child that owns the slot", async () => {
    const slow = makeModule("slow");
    const fast = makeModule("fast", { frameMs: 40 });
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(0);
      const rot = new RotationModule("test", [
        { module: slow, seconds: 10 },
        { module: fast, seconds: 3 },
      ]);
      await rot.start();
      const renderer = new MemoryRenderer();
      rot.draw(renderer, area as any); // starts the wall clock
      expect(rot.preferredFrameMs()).toBe(1000);
      vi.setSystemTime(10 * 1000);
      rot.draw(renderer, area as any);
      expect(rot.preferredFrameMs()).toBe(40);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("huds store (#58)", () => {
  it("clamps seconds to 2-60 with a 5 default", () => {
    expect(clampSeconds(undefined)).toBe(5);
    expect(clampSeconds(1)).toBe(2);
    expect(clampSeconds(100)).toBe(60);
    expect(clampSeconds(3)).toBe(3);
    expect(clampSeconds(33.6)).toBe(34);
  });

  it("reads and normalizes a HUD file", () => {
    const file = hudFile({
      startup: "hud/wochenende",
      huds: [
        {
          id: "wochenende",
          name: "Wochenende",
          modules: [
            { module: "school", seconds: 10 },
            { module: "washing", seconds: 3 },
            { module: 5 }, // no module name: dropped
            { module: "fluidd" }, // no seconds: clamped to 5
          ],
          footer: { kind: "status", sources: ["fluidd", "washing", "dishwasher", "unifi", "team"] },
        },
        { id: "broken" }, // no modules: dropped whole
        "nonsense", // dropped
      ],
    });
    const huds = readHuds(file);
    expect(huds?.startup).toBe("hud/wochenende");
    expect(huds?.huds).toHaveLength(1);
    const hud = huds?.huds[0];
    expect(hud?.modules).toEqual([
      { module: "school", seconds: 10 },
      { module: "washing", seconds: 3 },
      { module: "fluidd", seconds: 5 },
    ]);
    expect(hud?.footer).toEqual({ kind: "status", sources: ["fluidd", "washing", "unifi", "team"] });
  });

  it("returns null for missing, broken or non-HUD files (fallback chain)", () => {
    expect(readHuds(path.join(os.tmpdir(), "uschi-does-not-exist.json"))).toBeNull();
    expect(readHuds(rawHudFile("{ nope"))).toBeNull();
    expect(readHuds(hudFile({ something: "else" }))).toBeNull();
  });

  it("finds a HUD by id", () => {
    const file = hudFile({
      huds: [{ id: "a", name: "A", modules: [{ module: "school", seconds: 5 }] }],
    });
    expect(findHud(file, "a")?.name).toBe("A");
    expect(findHud(file, "b")).toBeNull();
  });

  it("maps HUD footers to the dispatcher's FooterConfig", () => {
    expect(hudFooterConfig(undefined)).toBeUndefined();
    expect(hudFooterConfig({ kind: "kids" })).toEqual({ kind: "kids" });
    expect(hudFooterConfig({ kind: "feed", url: "https://x" })).toEqual({
      kind: "feed",
      url: "https://x",
    });
    expect(hudFooterConfig({ kind: "status", sources: ["washing"] })).toEqual({
      kind: "status",
      sources: ["washing"],
    });
    expect(hudFooterConfig({ kind: "status", sources: [] })).toBeUndefined();
  });
});

describe("CustomHudModule (#58)", () => {
  const registry: Record<string, () => any> = {
    school: () => makeModule("school"),
    washing: () => makeModule("washing"),
    draw: () => makeModule("draw"),
  };

  function buildChild(moduleName: string, cache = new Map<string, any>()): any {
    if (moduleName === "draw" || moduleName === "hud" || moduleName.startsWith("hud/")) {
      return null;
    }
    const factory = registry[moduleName];
    if (!factory) {
      return null;
    }
    const key = moduleName;
    let child = cache.get(key);
    if (!child) {
      child = factory();
      cache.set(key, child);
    }
    return child;
  }

  it("builds its rotation from the definition and delegates drawing", async () => {
    const file = hudFile({
      huds: [
        {
          id: "wochenende",
          name: "Wochenende",
          modules: [
            { module: "school", seconds: 10 },
            { module: "washing", seconds: 3 },
          ],
        },
      ],
    });
    const cache = new Map<string, any>();
    const module = new CustomHudModule(
      "wochenende",
      () => findHud(file, "wochenende"),
      (name) => buildChild(name, cache),
      smallFont as any
    );
    expect(module.name).toBe("hud/wochenende");
    await module.start();
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    // school owns the first slot
    expect(cache.get("school").drawn).toBe(1);
    expect(cache.get("washing").drawn).toBe(0);
  });

  it("drops non-rotatable and unknown modules instead of failing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const file = hudFile({
      huds: [
        {
          id: "test",
          name: "Test",
          modules: [
            { module: "school", seconds: 5 },
            { module: "draw", seconds: 5 }, // full-panel: dropped
            { module: "unbekannt", seconds: 5 }, // unknown: dropped
          ],
        },
      ],
    });
    const module = new CustomHudModule(
      "test",
      () => findHud(file, "test"),
      (name) => buildChild(name),
      smallFont as any
    );
    await module.start();
    const renderer = new MemoryRenderer();
    expect(() => module.draw(renderer, area as any)).not.toThrow();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("shows the idle line when nothing is rotatable or the file is gone", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const module = new CustomHudModule(
      "leer",
      () => null, // file gone
      (name) => buildChild(name),
      smallFont as any
    );
    await module.start();
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).toContain("HUD leer • leer");
    expect(module.preferredFrameMs()).toBe(1000);
  });

  it("re-reads the definition on every activation: edits apply on the next start", async () => {
    const file = hudFile({
      huds: [{ id: "live", name: "Live", modules: [{ module: "school", seconds: 5 }] }],
    });
    const cache = new Map<string, any>();
    const module = new CustomHudModule(
      "live",
      () => findHud(file, "live"),
      (name) => buildChild(name, cache),
      smallFont as any
    );
    await module.start();
    const first = new MemoryRenderer();
    module.draw(first, area as any);
    expect(first.textOps.length).toBe(0); // the rotation drew, not text

    // the web UI edits the HUD: school out, washing in
    fs.writeFileSync(
      file,
      JSON.stringify({
        huds: [{ id: "live", name: "Live", modules: [{ module: "washing", seconds: 7 }] }],
      }),
      "utf-8"
    );
    await module.start(); // re-activation rebuilds from the file
    const second = new MemoryRenderer();
    module.draw(second, area as any);
    expect(cache.get("washing").drawn).toBe(1);
  });
});

describe("ModuleDispatcher dynamic hud routes (#58)", () => {
  function makeDispatcher(registry: Record<string, () => any>, resolveModule?: any) {
    const dispatcher = new ModuleDispatcher({
      registry,
      resolveModule,
      contentPadding: {},
      frameMs: {},
      footerFor: () => undefined,
      errorFont: smallFont as any,
      createFooter: () => ({ start: async () => {}, stop: () => {}, draw: () => {}, preferredFrameMs: () => 1000 }) as any,
      createKidsService: () => ({ start: async () => {}, stop: () => {}, headlines: () => [] }) as any,
      createStatusService: () => ({ start: async () => {}, stop: () => {}, band: async () => ({ source: "", headlines: [] }) }) as any,
    });
    return dispatcher;
  }

  it("activates a hud/<id> route via resolveModule and caches the instance", async () => {
    const file = hudFile({
      huds: [{ id: "x", name: "X", modules: [{ module: "school", seconds: 5 }] }],
    });
    const cache = new Map<string, any>();
    const resolveModule = (name: string) => {
      if (!name.startsWith("hud/")) {
        return undefined;
      }
      const id = name.slice(4);
      if (!findHud(file, id)) {
        return undefined; // like the index.ts resolver: unknown HUD
      }
      return () =>
        new CustomHudModule(
          id,
          () => findHud(file, id),
          (moduleName) =>
            moduleName === "school" ? (cache.get("school") ?? cache.set("school", makeModule("school")).get("school")) : null,
          smallFont as any
        );
    };
    const dispatcher = makeDispatcher({ school: () => makeModule("school") }, resolveModule);
    expect(await dispatcher.activate("hud/x", { awaitStart: true })).toBe(true);
    const renderer = new MemoryRenderer();
    dispatcher.drawFrame(renderer);
    expect(cache.get("school").drawn).toBe(1);

    // the unknown-name error path stays intact
    expect(await dispatcher.activate("hud/kein")).toBe(false);
    expect(await dispatcher.activate("gibtsnicht")).toBe(false);
  });
});
