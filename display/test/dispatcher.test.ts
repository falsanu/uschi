import { describe, expect, it } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import type { Module, Renderer, DrawArea } from "@uschi/renderer";
import {
  ModuleDispatcher,
  type FooterConfig,
  type FooterWidget,
  type KidsFooterService,
  HEADER_HEIGHT,
  FOOTER_HEIGHT,
} from "../src/dispatcher";

const font = { stringWidth: (text: string) => text.length * 5, height: () => 8 };

/** Flush the fire-and-forget starts (kids footer chains a .then). */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

interface FakeModule extends Module {
  messages: any[];
  lastArea?: DrawArea;
}

function fakeModule(
  name: string,
  log: string[],
  options: {
    interactive?: boolean;
    drawThrows?: boolean;
    preferredFrameMs?: () => number;
    drawFooter?: boolean;
    fullPanel?: boolean;
  } = {}
): FakeModule {
  const module: any = {
    name,
    messages: [] as any[],
    async start() {
      log.push(`start:${name}`);
    },
    stop() {
      log.push(`stop:${name}`);
    },
    draw(renderer: Renderer, area: DrawArea) {
      if (options.drawThrows) {
        throw new Error("boom");
      }
      log.push(`draw:${name}`);
      module.lastArea = area;
    },
  };
  if (options.fullPanel) {
    module.fullPanel = true;
  }
  if (options.interactive) {
    module.onMessage = (message: any) => module.messages.push(message);
  }
  if (options.preferredFrameMs) {
    module.preferredFrameMs = options.preferredFrameMs;
  }
  if (options.drawFooter) {
    module.drawFooter = (renderer: Renderer, x: number, y: number, width: number) => {
      log.push(`footer-strip:${name}`);
    };
  }
  return module as FakeModule;
}

function makeDispatcher(config: {
  modules: Record<string, () => Module>;
  log: string[];
  frameMs?: Record<string, number>;
  padding?: Record<string, { top: number; bottom: number }>;
  footerFor?: (name: string) => FooterConfig | undefined;
  footers?: FooterWidget[];
  kidsServices?: KidsFooterService[];
}) {
  const options = {
    registry: config.modules,
    contentPadding: config.padding ?? {},
    frameMs: config.frameMs ?? {},
    footerFor: config.footerFor ?? (() => undefined),
    errorFont: font,
    createFooter: () => {
      const footer: FooterWidget = {
        async start(url: string) {
          config.log.push(`footer-start:${url}`);
        },
        async startWithProvider() {
          config.log.push("footer-start-provider");
        },
        stop() {
          config.log.push("footer-stop");
        },
        draw() {
          config.log.push("footer-draw");
        },
        preferredFrameMs: () => 100,
      };
      config.footers?.push(footer);
      return footer;
    },
    createKidsService: () => {
      const service: KidsFooterService = {
        async start() {
          config.log.push("kids-start");
        },
        stop() {
          config.log.push("kids-stop");
        },
        headlines: () => [{ title: "kids-headline", teaser: "teaser" }],
      };
      config.kidsServices?.push(service);
      return service;
    },
    header: {
      draw: () => {
        config.log.push("header");
      },
    },
  };
  return new ModuleDispatcher(options);
}

describe("ModuleDispatcher switching", () => {
  it("switches in-process: stop the outgoing module, start the incoming one", async () => {
    const log: string[] = [];
    const a = fakeModule("a", log);
    const b = fakeModule("b", log);
    const dispatcher = makeDispatcher({ modules: { a: () => a, b: () => b }, log });

    await dispatcher.activate("a");
    expect(log).toEqual(["start:a"]);

    dispatcher.handleMessage({ type: "switch", module: "b" });
    await flush();
    expect(dispatcher.active?.name).toBe("b");
    expect(log).toEqual(["start:a", "stop:a", "start:b"]);
  });

  it("is lazy and cached: the factory runs once, the instance and its state survive", async () => {
    const log: string[] = [];
    const a = fakeModule("a", log);
    const b = fakeModule("b", log);
    let aBuilt = 0;
    const dispatcher = makeDispatcher({
      modules: {
        a: () => {
          aBuilt++;
          return a;
        },
        b: () => b,
      },
      log,
    });

    await dispatcher.activate("a");
    await dispatcher.activate("b");
    await dispatcher.activate("a");
    expect(aBuilt).toBe(1);
    // pause = stop, resume = start again, same instance
    expect(log).toEqual(["start:a", "stop:a", "start:b", "stop:b", "start:a"]);
  });

  it("re-switching the active module is a no-op", async () => {
    const log: string[] = [];
    const a = fakeModule("a", log);
    const dispatcher = makeDispatcher({ modules: { a: () => a }, log });

    await dispatcher.activate("a");
    await dispatcher.activate("a");
    expect(log).toEqual(["start:a"]);
  });

  it("keeps the active module when asked for an unknown one", async () => {
    const log: string[] = [];
    const a = fakeModule("a", log);
    const dispatcher = makeDispatcher({ modules: { a: () => a }, log });

    await dispatcher.activate("a");
    expect(await dispatcher.activate("nope")).toBe(false);
    expect(dispatcher.active?.name).toBe("a");
    expect(log).toEqual(["start:a"]);
  });

  it("delivers IPC only to the active interactive module", async () => {
    const log: string[] = [];
    const a = fakeModule("a", log, { interactive: true });
    const b = fakeModule("b", log, { interactive: true });
    const c = fakeModule("c", log); // not interactive
    const dispatcher = makeDispatcher({
      modules: { a: () => a, b: () => b, c: () => c },
      log,
    });

    await dispatcher.activate("a");
    dispatcher.handleMessage({ hello: 1 });
    expect(a.messages).toEqual([{ hello: 1 }]);

    // the switch request itself is consumed, never forwarded to a module
    dispatcher.handleMessage({ type: "switch", module: "b" });
    await flush();
    dispatcher.handleMessage({ hello: 2 });
    expect(a.messages).toEqual([{ hello: 1 }]); // a is off screen: silent
    expect(b.messages).toEqual([{ hello: 2 }]);
    expect(b.messages.some((m) => m?.type === "switch")).toBe(false);

    // a non-interactive active module simply ignores messages
    dispatcher.handleMessage({ type: "switch", module: "c" });
    await flush();
    expect(() => dispatcher.handleMessage({ hello: 3 })).not.toThrow();
    expect(c.messages).toEqual([]);
  });

  it("routes a throwing onMessage without crashing the child", async () => {
    const log: string[] = [];
    const a = fakeModule("a", log, { interactive: true });
    (a as any).onMessage = () => {
      throw new Error("handler boom");
    };
    const dispatcher = makeDispatcher({ modules: { a: () => a }, log });
    await dispatcher.activate("a");
    expect(() => dispatcher.handleMessage({ hello: 1 })).not.toThrow();
  });
});

describe("ModuleDispatcher frame derivation", () => {
  it("re-evaluates FRAME_MS for the active module on every call", async () => {
    const log: string[] = [];
    const slow = fakeModule("slow", log);
    const fast = fakeModule("fast", log);
    const animated = fakeModule("animated", log, { preferredFrameMs: () => 50 });
    const dispatcher = makeDispatcher({
      modules: { slow: () => slow, fast: () => fast, animated: () => animated },
      log,
      frameMs: { slow: 1000, fast: 20 },
    });

    await dispatcher.activate("slow");
    expect(dispatcher.frameMs()).toBe(1000);
    await dispatcher.activate("fast");
    expect(dispatcher.frameMs()).toBe(20);
    // preferredFrameMs() wins over the base rate (the default is 1000)
    await dispatcher.activate("animated");
    expect(dispatcher.frameMs()).toBe(50);
  });

  it("re-evaluates CONTENT_PADDING for the active module", async () => {
    const log: string[] = [];
    const tight = fakeModule("tight", log);
    const normal = fakeModule("normal", log);
    const dispatcher = makeDispatcher({
      modules: { tight: () => tight, normal: () => normal },
      log,
      padding: { tight: { top: 1, bottom: 0 } },
    });
    const renderer = new MemoryRenderer();

    await dispatcher.activate("tight");
    dispatcher.drawFrame(renderer);
    expect(tight.lastArea?.y).toBe(HEADER_HEIGHT + 1);
    expect(tight.lastArea?.height).toBe(
      renderer.height() - FOOTER_HEIGHT - HEADER_HEIGHT - 1 - 0
    );

    await dispatcher.activate("normal");
    dispatcher.drawFrame(renderer);
    // the default padding is 3 on both sides
    expect(normal.lastArea?.y).toBe(HEADER_HEIGHT + 3);
    expect(normal.lastArea?.height).toBe(
      renderer.height() - FOOTER_HEIGHT - HEADER_HEIGHT - 3 - 3
    );
  });

  it("stops and restarts the footer ticker with the module's config", async () => {
    const log: string[] = [];
    const footers: FooterWidget[] = [];
    const ticker = fakeModule("ticker", log);
    const plain = fakeModule("plain", log);
    const dispatcher = makeDispatcher({
      modules: { ticker: () => ticker, plain: () => plain },
      log,
      footerFor: (name) => (name === "ticker" ? { kind: "feed", url: "https://feed" } : undefined),
      footers,
    });
    const renderer = new MemoryRenderer();

    await dispatcher.activate("ticker");
    expect(log).toContain("footer-start:https://feed");
    dispatcher.drawFrame(renderer);
    expect(log).toContain("footer-draw");
    // the footer ticker lifts the module to its 100 ms floor
    expect(dispatcher.frameMs()).toBe(100);

    log.length = 0;
    await dispatcher.activate("plain");
    expect(log).toContain("footer-stop");
    log.length = 0;
    dispatcher.drawFrame(renderer);
    expect(log).not.toContain("footer-draw");

    // back on the ticker route: the cached widget restarts (no second instance)
    log.length = 0;
    await dispatcher.activate("ticker");
    expect(footers).toHaveLength(1);
    expect(log).toContain("footer-start:https://feed");
    dispatcher.drawFrame(renderer);
    expect(log).toContain("footer-draw");
  });

  it("starts and stops the kids footer service with its module, keeping the instance", async () => {
    const log: string[] = [];
    const kidsServices: KidsFooterService[] = [];
    const kid = fakeModule("kid", log);
    const plain = fakeModule("plain", log);
    const dispatcher = makeDispatcher({
      modules: { kid: () => kid, plain: () => plain },
      log,
      footerFor: (name) => (name === "kid" ? { kind: "kids" } : undefined),
      kidsServices,
    });

    await dispatcher.activate("kid");
    await flush();
    expect(log).toContain("kids-start");
    expect(log).toContain("footer-start-provider");

    log.length = 0;
    await dispatcher.activate("plain");
    expect(log).toContain("kids-stop");
    expect(log).toContain("footer-stop");

    log.length = 0;
    await dispatcher.activate("kid");
    await flush();
    expect(kidsServices).toHaveLength(1); // cached, not rebuilt
    expect(log).toContain("kids-start");
  });

  it("gives the module the footer strip when no ticker is configured", async () => {
    const log: string[] = [];
    const owner = fakeModule("owner", log, { drawFooter: true });
    const tickerOwner = fakeModule("tickerowner", log, { drawFooter: true });
    const dispatcher = makeDispatcher({
      modules: { owner: () => owner, tickerowner: () => tickerOwner },
      log,
      footerFor: (name) => (name === "tickerowner" ? { kind: "feed", url: "https://feed" } : undefined),
    });
    const renderer = new MemoryRenderer();

    await dispatcher.activate("owner");
    dispatcher.drawFrame(renderer);
    expect(log).toContain("footer-strip:owner");

    log.length = 0;
    await dispatcher.activate("tickerowner");
    dispatcher.drawFrame(renderer);
    // a configured ticker wins over the module's own strip
    expect(log).toContain("footer-draw");
    expect(log).not.toContain("footer-strip:tickerowner");
  });
});

describe("ModuleDispatcher crash net", () => {
  it("shows an error line instead of exiting when a frame throws", async () => {
    const log: string[] = [];
    const bad = fakeModule("bad", log, { drawThrows: true });
    const good = fakeModule("good", log);
    const dispatcher = makeDispatcher({ modules: { bad: () => bad, good: () => good }, log });
    const renderer = new MemoryRenderer();

    await dispatcher.activate("bad");
    expect(() => dispatcher.drawFrame(renderer)).not.toThrow();
    const errorOp = renderer.textOps.find((op) => op.text.startsWith("Fehler:"));
    expect(errorOp).toBeTruthy();
    expect(errorOp?.text).toContain("boom");

    // the loop keeps running: the next frame draws the module content again
    await dispatcher.activate("good");
    dispatcher.drawFrame(renderer);
    expect(log).toContain("draw:good");
  });

  it("never throws even when drawing the error line fails", async () => {
    const log: string[] = [];
    const bad = fakeModule("bad", log, { drawThrows: true });
    const dispatcher = new ModuleDispatcher({
      registry: { bad: () => bad },
      contentPadding: {},
      frameMs: {},
      footerFor: () => undefined,
      errorFont: font,
      createFooter: () => {
        throw new Error("no footer");
      },
      createKidsService: () => {
        throw new Error("no kids");
      },
      header: {
        // a header that throws must not take the error line down either
        draw: () => {
          throw new Error("header boom");
        },
      },
    });
    const renderer = new MemoryRenderer();

    await dispatcher.activate("bad");
    expect(() => dispatcher.drawFrame(renderer)).not.toThrow();
  });
});

describe("ModuleDispatcher full-panel modules (#68)", () => {
  it("grants the full 192x128, draws no header and no footer strip", async () => {
    const log: string[] = [];
    const lava = fakeModule("lava", log, { fullPanel: true, drawFooter: true });
    const dispatcher = makeDispatcher({ modules: { lava: () => lava }, log });

    await dispatcher.activate("lava");
    dispatcher.drawFrame(new MemoryRenderer());
    expect(lava.lastArea).toEqual({ x: 0, y: 0, width: 192, height: 128 });
    expect(log).not.toContain("header");
    expect(log).not.toContain("footer-strip:lava");
    expect(log).toContain("draw:lava");
  });

  it("keeps header and footer strip for a regular module (regression)", async () => {
    const log: string[] = [];
    const bvg = fakeModule("bvg", log, { drawFooter: true });
    const dispatcher = makeDispatcher({ modules: { bvg: () => bvg }, log });

    await dispatcher.activate("bvg");
    dispatcher.drawFrame(new MemoryRenderer());
    expect((bvg.lastArea as any).y).toBe(HEADER_HEIGHT + 3);
    expect(log).toContain("header");
    expect(log).toContain("footer-strip:bvg");
  });
});
