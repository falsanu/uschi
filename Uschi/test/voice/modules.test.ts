import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { MODULES, describeModules, routeFor } from "../../src/voice/modules";
import { normalizeUtterance } from "../../src/voice/normalize";

/** the SERVICES keys, read from the source: importing the command starts too much */
function serviceRoutes(): string[] {
  const source = fs.readFileSync(path.resolve(__dirname, "../../src/commands/webserver/index.ts"), "utf8");
  const block = source.match(/const SERVICES[^{]*\{([\s\S]*?)\n\};/)![1];
  return [...block.matchAll(/^\s*"?([\w-]+)"?:/gm)].map((m) => m[1]);
}

describe("module infos", () => {
  it("describe every startable route", () => {
    const aliases = ["display", "gui"]; // other names for hud
    expect(Object.keys(MODULES).sort()).toEqual(
      serviceRoutes().filter((route) => !aliases.includes(route)).sort()
    );
  });

  it("use each spoken word once, in the form the fast path compares", () => {
    const words = Object.values(MODULES).flatMap((info) => info.words);
    expect(words.filter((word, i) => words.indexOf(word) !== i)).toEqual([]);
    expect(words.filter((word) => normalizeUtterance(word) !== word)).toEqual([]);
  });

  it("find the route by word or name, only among the known ones", () => {
    expect(routeFor("Druckstatus", ["fluidd"])).toBe("fluidd");
    expect(routeFor("untis-exams", ["untis-exams"])).toBe("untis-exams");
    expect(routeFor("Druckstatus", ["hud"])).toBeNull();
  });

  it("tell the LLM what a module shows", () => {
    expect(describeModules(["fluidd", "gui"])).toMatch(/^- fluidd: Status des 3D-Druckers.*druckstatus.*\)$/);
  });
});

describe("commute views by voice (#110)", () => {
  const known = ["commute", "commute/helena", "commute/jan"];
  it("finds a family member's view", () => {
    expect(routeFor("Weg von Helena", known)).toBe("commute/helena");
    expect(routeFor("Helenas Weg", known)).toBe("commute/helena");
    expect(routeFor("Jan Weg", known)).toBe("commute/jan");
    expect(routeFor("Arbeitsweg", known)).toBe("commute");
    expect(routeFor("Weg von Mathilda", known)).toBeNull();
  });
});
