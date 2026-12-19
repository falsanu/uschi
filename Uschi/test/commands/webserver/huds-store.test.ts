import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  HudsStore,
  HudInput,
  ValidationError,
  slugify,
  isValidHudId,
} from "../../../src/commands/webserver/huds-store";

function weekendHud(overrides: Partial<HudInput> = {}): HudInput {
  return {
    name: "Wochenende",
    modules: [
      { module: "school", seconds: 10 },
      { module: "washing", seconds: 3 },
    ],
    footer: { kind: "status", sources: ["fluidd", "washing"] },
    ...overrides,
  };
}

describe("HudsStore", () => {
  let file: string;

  beforeEach(() => {
    file = path.join(os.tmpdir(), `uschi-huds-${Math.random().toString(36).slice(2)}.json`);
  });

  afterEach(() => {
    fs.rmSync(file, { force: true });
    fs.rmSync(`${file}.tmp`, { force: true });
  });

  it("reads an empty store from a missing file, never creates one", () => {
    const store = new HudsStore(file);
    expect(store.read()).toEqual({ huds: [] });
    expect(fs.existsSync(file)).toBe(false);
  });

  it("throws on a corrupt file instead of wiping it", () => {
    fs.writeFileSync(file, "{ nope", "utf8");
    const store = new HudsStore(file);
    expect(() => store.read()).toThrow();
    expect(fs.readFileSync(file, "utf8")).toBe("{ nope"); // untouched
  });

  it("creates a HUD with a URL-safe slug from its name and round-trips it", () => {
    const store = new HudsStore(file);
    const created = store.create(weekendHud());
    expect(created.id).toBe("wochenende");
    expect(created.modules).toEqual([
      { module: "school", seconds: 10 },
      { module: "washing", seconds: 3 },
    ]);
    expect(store.find("wochenende")).toEqual(created);
    expect(store.list()).toHaveLength(1);
    // atomic write: no temp file left behind
    expect(fs.existsSync(`${file}.tmp`)).toBe(false);
  });

  it("slugs umlauts and makes duplicate names unique", () => {
    const store = new HudsStore(file);
    expect(slugify("Mein schönes Wochenende!")).toBe("mein-schoenes-wochenende");
    store.create({ ...weekendHud(), name: "Wochenende" });
    store.create({ ...weekendHud(), name: "Wochenende" });
    store.create({ ...weekendHud(), name: "Wochenende" });
    const ids = store.list().map((hud) => hud.id);
    expect(new Set(ids).size).toBe(3);
    expect(ids).toEqual(["wochenende", "wochenende-2", "wochenende-3"]);
  });

  it("updates a HUD and rejects unknown ids", () => {
    const store = new HudsStore(file);
    store.create(weekendHud());
    const updated = store.update("wochenende", { ...weekendHud(), name: "Sonntag" });
    expect(updated.name).toBe("Sonntag");
    expect(store.find("wochenende")?.name).toBe("Sonntag");
    expect(() => store.update("kein-hud", weekendHud())).toThrow(ValidationError);
  });

  it("deletes a HUD and clears a startup that pointed at it", () => {
    const store = new HudsStore(file);
    store.create(weekendHud());
    store.setStartup("hud/wochenende");
    store.remove("wochenende");
    expect(store.list()).toEqual([]);
    expect(store.read().startup).toBeUndefined();
  });

  it("validates: name, at least one module, catalog-only modules, 2-60 seconds", () => {
    const store = new HudsStore(file);
    expect(() => store.create({ ...weekendHud(), name: "  " })).toThrow(/name/);
    expect(() => store.create({ ...weekendHud(), modules: [] })).toThrow(/at least one module/);
    expect(() =>
      store.create({ ...weekendHud(), modules: [{ module: "draw", seconds: 5 }] })
    ).toThrow(/unknown module: draw/);
    expect(() =>
      store.create({ ...weekendHud(), modules: [{ module: "school", seconds: 1 }] })
    ).toThrow(/2-60/);
    expect(() =>
      store.create({ ...weekendHud(), modules: [{ module: "school", seconds: 61 }] })
    ).toThrow(/2-60/);
    // valid entries still pass
    expect(store.create(weekendHud()).id).toBe("wochenende");
  });

  it("accepts the live matchday of one league as a HUD module (#102)", () => {
    const store = new HudsStore(file);
    const hud = store.create({
      ...weekendHud(),
      modules: [{ module: "soccer-bl2", seconds: 30 }],
      footer: { kind: "status", sources: ["team"] },
    });
    expect(hud.modules).toEqual([{ module: "soccer-bl2", seconds: 30 }]);
    expect(hud.footer).toEqual({ kind: "status", sources: ["team"] });
  });

  it("validates the footer kinds", () => {
    const store = new HudsStore(file);
    expect(() => store.create({ ...weekendHud(), footer: { kind: "feed" } })).toThrow(/url/);
    expect(() =>
      store.create({ ...weekendHud(), footer: { kind: "status", sources: [] } })
    ).toThrow(/fluidd, washing, unifi and\/or team/);
    expect(() =>
      store.create({ ...weekendHud(), footer: { kind: "telepathy" } as any })
    ).toThrow(/kids, feed or status/);
    expect(() =>
      store.create({ ...weekendHud(), footer: { kind: "feed", url: "ftp://nope" } })
    ).toThrow(/http/);
    expect(
      store.create({ ...weekendHud(), footer: { kind: "kids" } }).footer
    ).toEqual({ kind: "kids" });
    // no footer is fine
    expect(store.create({ ...weekendHud(), name: "Ohne", footer: undefined }).footer).toBeUndefined();
  });

  it("resolves the startup route only for known routes", () => {
    const store = new HudsStore(file);
    const known = ["draw", "hudschool", "status", "hud/wochenende"];
    // nothing stored: no startup, the env decides
    expect(store.startupRoute(known)).toBeUndefined();

    store.create(weekendHud());
    store.setStartup("hud/wochenende");
    expect(store.startupRoute(known)).toBe("hud/wochenende");

    store.setStartup("hud/kein-hud");
    expect(store.startupRoute(known)).toBeUndefined(); // dangling: rejected

    store.setStartup("gibtsnicht");
    expect(store.startupRoute(known)).toBeUndefined(); // unknown: rejected

    store.setStartup("hudschool");
    expect(store.startupRoute(known)).toBe("hudschool"); // static route: fine

    fs.writeFileSync(file, "{ nope", "utf8");
    expect(store.startupRoute(known)).toBeUndefined(); // corrupt file: env decides
  });

  it("accepts only URL-safe ids in API paths", () => {
    expect(isValidHudId("wochenende")).toBe(true);
    expect(isValidHudId("mein-schoenes-wochenende-2")).toBe(true);
    expect(isValidHudId("Weekend")).toBe(false);
    expect(isValidHudId("a/b")).toBe(false);
    expect(isValidHudId("")).toBe(false);
  });
});
