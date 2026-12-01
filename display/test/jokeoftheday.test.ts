import { afterEach, describe, expect, it } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import {
  JokeOfTheDayModule,
  parseJokes,
  dateKey,
  jokeIndexForDate,
} from "../src/modules/jokeoftheday";

const font = { stringWidth: (t: string) => t.length * 5, height: () => 8 };
const area = { x: 3, y: 27, width: 186, height: 82 };

/** Injectable seams: fetcher, fallback and clock are all fake. */
const started: JokeOfTheDayModule[] = [];
async function startModule(
  fetcher: () => Promise<string>,
  opts: { fallbackReader?: () => string[]; now?: () => Date } = {}
): Promise<JokeOfTheDayModule> {
  const module = new JokeOfTheDayModule(font, {
    url: "https://witzapi.de/api/joke/?limit=10",
    fetcher,
    fallbackReader: opts.fallbackReader ?? (() => []),
    now: opts.now ?? (() => new Date("2026-12-01T12:00:00")),
  });
  await module.start();
  started.push(module);
  return module;
}

afterEach(() => {
  while (started.length) {
    started.pop()?.stop();
  }
});

describe("parseJokes", () => {
  it("parses the pinned witzapi.de format: array of { text, language }", () => {
    const api = JSON.stringify([
      { text: "Was sitzt auf einem Baum und winkt? – Ein Huhu!", language: "de" },
      { text: "  Zweiter Witz  ", language: "de" },
    ]);
    expect(parseJokes(api)).toEqual([
      "Was sitzt auf einem Baum und winkt? – Ein Huhu!",
      "Zweiter Witz",
    ]);
  });

  it("accepts schema drift: string arrays, { jokes } wrappers, { joke } objects", () => {
    expect(parseJokes(JSON.stringify(["A", "B"]))).toEqual(["A", "B"]);
    expect(parseJokes(JSON.stringify({ jokes: [{ text: "A" }] }))).toEqual(["A"]);
    expect(parseJokes(JSON.stringify([{ joke: "A" }]))).toEqual(["A"]);
  });

  it("returns an empty pool for unknown formats instead of throwing", () => {
    expect(parseJokes("<!DOCTYPE html><pre>Cannot GET /api/joke</pre>")).toEqual([]);
    expect(parseJokes(JSON.stringify({ error: "rate limited" }))).toEqual([]);
    expect(parseJokes(JSON.stringify([null, 42, { text: 7 }, ""]))).toEqual([]);
    expect(parseJokes("")).toEqual([]);
  });
});

describe("dateKey / jokeIndexForDate", () => {
  it("formats the local calendar day as YYYY-MM-DD", () => {
    expect(dateKey(new Date(2026, 11, 1, 12, 0, 0))).toBe("2026-12-01");
    expect(dateKey(new Date(2026, 0, 9, 0, 30, 0))).toBe("2026-01-09");
  });

  it("is deterministic and stays inside the pool", () => {
    expect(jokeIndexForDate("2026-12-01", 7)).toBe(jokeIndexForDate("2026-12-01", 7));
    expect(jokeIndexForDate("2026-12-01", 7)).toBeLessThan(7);
    expect(jokeIndexForDate("2026-12-01", 1)).toBe(0);
    expect(jokeIndexForDate("2026-12-01", 0)).toBe(0);
  });
});

describe("JokeOfTheDayModule", () => {
  it("draws the joke of the day chosen by the date hash", async () => {
    const pool = ["Erster Witz", "Zweiter Witz", "Dritter Witz"];
    const module = await startModule(async () => JSON.stringify(pool.map((text) => ({ text }))));
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).toContain(
      pool[jokeIndexForDate("2026-12-01", pool.length)]
    );
  });

  it("shows a short joke as a centered static block without scrolling", async () => {
    const joke = "Was ist gruen und klopft an die Tuer? Ein Klopfsalat!";
    const module = await startModule(async () => JSON.stringify([{ text: joke }]));
    expect(module.preferredFrameMs()).toBe(1000);
    const first = new MemoryRenderer();
    module.draw(first, area as any);
    // wrapped to at least one line, centered inside the content area
    expect(first.textOps.length).toBeGreaterThan(0);
    for (const op of first.textOps) {
      expect(op.x).toBeGreaterThan(area.x);
      expect(op.y).toBeLessThan(area.y + area.height);
    }
    // static: a second frame draws the same lines at the same positions
    const second = new MemoryRenderer();
    module.draw(second, area as any);
    expect(second.textOps).toEqual(first.textOps);
  });

  it("scrolls a joke that is too tall for the content area", async () => {
    const joke = Array.from({ length: 40 }, (_, i) => `Zeile ${i + 1} eines viel zu langen Witzes`).join(" ");
    const module = await startModule(async () => JSON.stringify([{ text: joke }]));
    const first = new MemoryRenderer();
    module.draw(first, area as any);
    expect(module.preferredFrameMs()).toBe(100); // scroll speed after the first frame
    expect(first.textOps).toHaveLength(1); // one band, not wrapped lines
    const second = new MemoryRenderer();
    module.draw(second, area as any);
    // the band travels left, 2 px per frame, entering at the right edge
    expect(second.textOps[0].x).toBe(first.textOps[0].x - 2);
    expect(first.textOps[0].x).toBe(area.x + area.width - 2);
  });

  it("falls back to the local jokes file when the endpoint is dead", async () => {
    const pool = ["Fallback-Witz A", "Fallback-Witz B"];
    const module = await startModule(
      async () => {
        throw new Error("endpoint down");
      },
      { fallbackReader: () => pool }
    );
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).toContain(
      pool[jokeIndexForDate("2026-12-01", pool.length)]
    );
  });

  it("shows a status line when endpoint and fallback are both gone", async () => {
    const module = await startModule(
      async () => {
        throw new Error("endpoint down");
      },
      { fallbackReader: () => [] }
    );
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).toContain("Witz offline");
  });

  it("keeps the last joke when a later fetch fails", async () => {
    let fail = false;
    const module = await startModule(async () => {
      if (fail) {
        throw new Error("offline");
      }
      return JSON.stringify([{ text: "Stehender Witz" }]);
    });
    fail = true;
    await module.start(); // second poll hits the guard
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).toContain("Stehender Witz");
  });

  it("keeps the joke stable for the whole day across pool refreshes", async () => {
    let calls = 0;
    const module = await startModule(async () => {
      calls++;
      return calls === 1
        ? JSON.stringify(["Witz des Tages aus dem ersten Pool"])
        : JSON.stringify(["Witz aus einem frischen Pool"]);
    });
    await module.start(); // refresh mid-day: same date, new random pool
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).toContain("Witz des Tages aus dem ersten Pool");
  });

  it("picks a new joke when the day rolls over", async () => {
    const pool = ["Witz A", "Witz B", "Witz C"];
    let day = 0;
    const days = [new Date(2026, 11, 1, 12, 0, 0), new Date(2026, 11, 2, 12, 0, 0)];
    // only meaningful when the two days hash to different indices; pick
    // a pair of consecutive days that actually differ
    let first = "2026-12-01";
    let second = "2026-12-02";
    for (let d = 1; d < 30; d++) {
      const a = `2026-12-${String(d).padStart(2, "0")}`;
      const b = `2026-12-${String(d + 1).padStart(2, "0")}`;
      if (jokeIndexForDate(a, pool.length) !== jokeIndexForDate(b, pool.length)) {
        first = a;
        second = b;
        break;
      }
    }
    days[0] = new Date(`${first}T12:00:00`);
    days[1] = new Date(`${second}T12:00:00`);
    const module = await startModule(async () => JSON.stringify(pool.map((text) => ({ text }))), {
      now: () => days[Math.min(day, 1)],
    });
    const firstDay = new MemoryRenderer();
    module.draw(firstDay, area as any);
    expect(firstDay.textOps.map((op) => op.text)).toContain(
      pool[jokeIndexForDate(first, pool.length)]
    );
    day = 1;
    await module.start(); // next poll is on the new day
    const nextDay = new MemoryRenderer();
    module.draw(nextDay, area as any);
    expect(nextDay.textOps.map((op) => op.text)).toContain(
      pool[jokeIndexForDate(second, pool.length)]
    );
    expect(nextDay.textOps.map((op) => op.text)).not.toEqual(
      firstDay.textOps.map((op) => op.text)
    );
  });
});
