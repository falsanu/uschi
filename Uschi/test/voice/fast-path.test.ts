import { describe, it, expect } from "vitest";
import { matchFastPath } from "../../src/voice/fast-path";
import { normalizeUtterance } from "../../src/voice/normalize";

const ROUTES = ["hud", "hudschool", "soccer", "campfire", "lava", "watchfaces", "jokeoftheday", "tasks", "untis", "fluidd", "washing"];

describe("fast path", () => {
  it("normalizes punctuation and case", () => {
    expect(normalizeUtterance("Uschi, starte Wetter!")).toBe("uschi starte wetter");
  });

  it.each([
    ["Uschi starte Wetter", "hud"],
    ["Uschi, starte das Wetter.", "hud"],
    ["starte Lagerfeuer", "campfire"],
    ["Uschi zeig mir die Uhr", "watchfaces"],
    ["Mach mal das Lagerfeuer an", "campfire"],
    ["Uschi schalte auf Fußball", "soccer"],
    ["Uschi starte hudschool", "hudschool"],
    ["Uschi zeig mir einen Witz", "jokeoftheday"],
    ["Uschi starte Stundenplan", "untis"],
    ["Zeig mir den Druckstatus", "fluidd"],
    ["Druckstatus", "fluidd"],
    ["Uschi, Druckstatus bitte!", "fluidd"],
    ["Zeig die 3D-Drucker an", "fluidd"],
    ["Die Wäsche", "washing"],
  ])("%s -> %s", (text, route) => {
    expect(matchFastPath(text, ROUTES)?.route).toBe(route);
  });

  it("switches the display off", () => {
    expect(matchFastPath("Uschi, schalte dich aus", ROUTES)?.route).toBe("off");
  });

  it("leaves everything else to the LLM", () => {
    expect(matchFastPath("Uschi füge Milch zu Jans Todo-Liste hinzu", ROUTES)).toBeNull();
    expect(matchFastPath("Wie wird das Wetter morgen?", ROUTES)).toBeNull();
    expect(matchFastPath("starte das Wetter für morgen", ROUTES)).toBeNull();
    expect(matchFastPath("Wie lange braucht der Druck noch?", ROUTES)).toBeNull();
    expect(matchFastPath("starte Raketen", ROUTES)).toBeNull();
  });

  it("only offers routes the host knows", () => {
    expect(matchFastPath("starte Lagerfeuer", ["hud"])).toBeNull();
  });
});
