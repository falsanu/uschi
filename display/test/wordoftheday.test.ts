import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import {
  DEFAULT_WORD_OF_THE_DAY_URL,
  WordOfTheDayModule,
  WordOfTheDayService,
  parseAtomEntries,
  pickFallbackEntry,
} from "../src/modules/wordoftheday";

const wordFont = { stringWidth: (t: string) => t.length * 7, height: () => 12 };
const textFont = { stringWidth: (t: string) => t.length * 6, height: () => 8 };
// the 192x128 rig: 128 px minus header, footer and padding leave 88 px
const area = { x: 3, y: 27, width: 186, height: 88 };

/** A DWDS-shaped Atom document around the given entries. */
function atomXml(entries: Array<{ word: string; meaning: string }>): string {
  const body = entries
    .map(
      (entry) =>
        `<entry><title>${entry.word}</title>` +
        `<content type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml">` +
        `<p>${entry.meaning}</p>` +
        `<p><i>Der lange Artikel dazu, der nicht auf die Matrix gehoert.</i></p>` +
        `</div></content></entry>`
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom"><title>DWDS: Artikel des Tages</title>${body}</feed>`;
}

const FEED = atomXml([
  {
    word: "T&#252;rchen, das",
    meaning:
      'in einen <a href="https://de.wikipedia.org/wiki/Adventskalender">Adventskalender</a> eingesetzte kleine T&#252;r',
  },
  { word: "Sternstunde, die", meaning: "Zeitpunkt einer besonders guenstigen Wendung" },
]);

const FALLBACK = {
  entries: [
    { word: "Zimtschnecke, die", meaning: "aus Hefeteig gerolltes kleines Gebaeck mit Zimt" },
    { word: "kuscheln, Verb", meaning: "sich behaglich anschmiegen" },
  ],
};

let tmpDir: string;
beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wordoftheday-"));
});
afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function writeJson(name: string, data: unknown): string {
  const file = path.join(tmpDir, name);
  fs.writeFileSync(file, JSON.stringify(data));
  return file;
}

function offlineFetcher(): () => Promise<string> {
  return async () => {
    throw new Error("offline");
  };
}

const started: WordOfTheDayService[] = [];
async function startService(service: WordOfTheDayService): Promise<WordOfTheDayService> {
  await service.start();
  started.push(service);
  return service;
}

afterEach(() => {
  while (started.length) {
    started.pop()?.stop();
  }
});

describe("parseAtomEntries", () => {
  it("extracts word and definition, nested tags stripped and entities decoded", () => {
    const entries = parseAtomEntries(FEED);
    expect(entries).toEqual([
      { word: "Türchen, das", meaning: "in einen Adventskalender eingesetzte kleine Tür" },
      { word: "Sternstunde, die", meaning: "Zeitpunkt einer besonders guenstigen Wendung" },
    ]);
  });

  it("takes only the first paragraph of the content", () => {
    const [first] = parseAtomEntries(FEED);
    expect(first.meaning).not.toContain("Artikel");
  });

  it("strips the word prefix the feed repeats in its definition paragraph", () => {
    const xml = atomXml([
      { word: "Türchen, das", meaning: "T&#252;rchen, das: kleine T&#252;r im Adventskalender" },
    ]);
    expect(parseAtomEntries(xml)).toEqual([
      { word: "Türchen, das", meaning: "kleine Tür im Adventskalender" },
    ]);
  });

  it("sanitizes beyond Latin-1 for the matrix fonts", () => {
    const xml = atomXml([
      { word: "Wort \u2013 das", meaning: "Bedeutung \u201Emit\u201C Anf\u00fchrungen\u2026" },
    ]);
    expect(parseAtomEntries(xml)).toEqual([
      { word: "Wort - das", meaning: "Bedeutung mit Anführungen..." },
    ]);
  });

  it("returns an empty list for a feed without entries", () => {
    expect(parseAtomEntries("<feed><title>DWDS</title></feed>")).toEqual([]);
  });
});

describe("pickFallbackEntry", () => {
  it("cycles the seed entries by day of the year", () => {
    const second = pickFallbackEntry(FALLBACK, 2);
    const third = pickFallbackEntry(FALLBACK, 3);
    expect(second?.word).toBe("Zimtschnecke, die");
    expect(third?.word).toBe("kuscheln, Verb");
    // day 4 wraps around to the first entry again
    expect(pickFallbackEntry(FALLBACK, 4)?.word).toBe("Zimtschnecke, die");
  });

  it("returns null without usable entries", () => {
    expect(pickFallbackEntry({ entries: [] }, 1)).toBeNull();
    expect(pickFallbackEntry({}, 1)).toBeNull();
    expect(pickFallbackEntry({ entries: [{ meaning: "ohne Wort" }] }, 1)).toBeNull();
  });
});

describe("WordOfTheDayService", () => {
  it("fetches the newest feed entry and persists it to the cache", async () => {
    const cacheFile = path.join(tmpDir, "cache.json");
    const service = await startService(
      new WordOfTheDayService({
        url: DEFAULT_WORD_OF_THE_DAY_URL,
        cacheFile,
        fetcher: async () => FEED,
      })
    );
    expect(service.entry()).toEqual({
      word: "Türchen, das",
      meaning: "in einen Adventskalender eingesetzte kleine Tür",
    });
    const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
    expect(cached.word).toBe("Türchen, das");
    expect(cached.fetchedAt).toBeTruthy();
  });

  it("a failed fetch keeps the last word (ADR-0001 guard)", async () => {
    const cacheFile = writeJson("cache.json", { word: "Krähenschreck, der", meaning: "aus dem Cache" });
    const service = await startService(
      new WordOfTheDayService({
        url: DEFAULT_WORD_OF_THE_DAY_URL,
        cacheFile,
        fetcher: offlineFetcher(),
      })
    );
    expect(service.entry()).toEqual({ word: "Krähenschreck, der", meaning: "aus dem Cache" });
  });

  it("a cold start reads the cache without any fetch", () => {
    const cacheFile = writeJson("cache.json", { word: "Krähenschreck, der", meaning: "aus dem Cache" });
    const service = new WordOfTheDayService({
      url: DEFAULT_WORD_OF_THE_DAY_URL,
      cacheFile,
      fetcher: offlineFetcher(),
    });
    expect(service.entry()).toEqual({ word: "Krähenschreck, der", meaning: "aus dem Cache" });
  });

  it("without cache or network the seed file supplies the word", async () => {
    const fallbackFile = writeJson("fallback.json", FALLBACK);
    const service = await startService(
      new WordOfTheDayService({
        url: DEFAULT_WORD_OF_THE_DAY_URL,
        cacheFile: path.join(tmpDir, "none.json"),
        fallbackFile,
        fetcher: offlineFetcher(),
      })
    );
    // the seed cycles by day of the year: any of its entries is correct
    expect(FALLBACK.entries.map((entry) => entry.word)).toContain(service.entry()?.word);
  });
});

describe("WordOfTheDayModule", () => {
  function makeModule(service: WordOfTheDayService): WordOfTheDayModule {
    return new WordOfTheDayModule(service, { wordFont, textFont });
  }

  it("draws the word in the 6x12 line and the meaning below, static and centered", async () => {
    const service = await startService(
      new WordOfTheDayService({
        url: DEFAULT_WORD_OF_THE_DAY_URL,
        cacheFile: path.join(tmpDir, "cache.json"),
        fetcher: async () => atomXml([{ word: "Türchen, das", meaning: "kleine T&#252;r" }]),
      })
    );
    const module = makeModule(service);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    const texts = renderer.textOps.map((op) => op.text);
    expect(texts).toContain("Türchen, das");
    expect(texts).toContain("kleine Tür");
    // the meaning line sits below the 12 px word line plus the block gap
    const meaning = renderer.textOps.find((op) => op.text === "kleine Tür")!;
    expect(meaning.y).toBe(area.y + 12 + 1 + 3);
    expect(meaning.x).toBe(area.x + 2);
  });

  it("wraps a long meaning into static flow text lines, no ticker", async () => {
    const words = Array.from({ length: 5 }, (_, i) => `bedeutungswort${i}x`);
    const service = await startService(
      new WordOfTheDayService({
        url: DEFAULT_WORD_OF_THE_DAY_URL,
        cacheFile: path.join(tmpDir, "cache.json"),
        fetcher: async () => atomXml([{ word: "Bandwurmwort, das", meaning: words.join(" ") }]),
      })
    );
    const module = makeModule(service);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    // 20-char words at 6 px each: one word per line, never off the area
    const meaningOps = renderer.textOps.filter((op) => op.y >= area.y + 16);
    expect(meaningOps.map((op) => op.text)).toEqual(words);
    meaningOps.forEach((op, i) => {
      expect(op.x).toBe(area.x + 2);
      expect(op.y).toBe(area.y + 16 + i * 10);
    });
  });

  it("clips meaning lines that do not fit the area", async () => {
    const words = Array.from({ length: 20 }, (_, i) => `bedeutungswort${i}x`);
    const service = await startService(
      new WordOfTheDayService({
        url: DEFAULT_WORD_OF_THE_DAY_URL,
        cacheFile: path.join(tmpDir, "cache.json"),
        fetcher: async () => atomXml([{ word: "Wort, das", meaning: words.join(" ") }]),
      })
    );
    const module = makeModule(service);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    // 88 px area: 16 px word block + gap leave room for 7 meaning lines
    const meaningOps = renderer.textOps.filter((op) => op.y >= area.y + 16);
    expect(meaningOps).toHaveLength(7);
    const last = meaningOps[meaningOps.length - 1];
    expect(last.y + 8).toBeLessThanOrEqual(area.y + area.height);
  });

  it("falls back to the 5x8 line when the word outgrows the 6x12 line", async () => {
    const service = await startService(
      new WordOfTheDayService({
        url: DEFAULT_WORD_OF_THE_DAY_URL,
        cacheFile: path.join(tmpDir, "cache.json"),
        fetcher: async () =>
          atomXml([{ word: "Donaudampfschifffahrtsgesellschaftskapitaen, der", meaning: "kurz" }]),
      })
    );
    const module = makeModule(service);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    const word = renderer.textOps.find((op) => op.text.startsWith("Donaudampfschifffahrt"))!;
    const meaning = renderer.textOps.find((op) => op.text === "kurz")!;
    // the word line shrank to 8 px: the meaning sits right below the block
    expect(word.y).toBe(area.y);
    expect(meaning.y).toBe(area.y + 2 * (8 + 1) + 3);
  });

  it("shows its offline note when there is no word at all", () => {
    const service = new WordOfTheDayService({
      url: DEFAULT_WORD_OF_THE_DAY_URL,
      cacheFile: path.join(tmpDir, "none.json"),
      fetcher: offlineFetcher(),
    });
    const module = makeModule(service);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).toContain("Wort des Tages offline");
  });
});
