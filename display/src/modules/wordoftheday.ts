import * as fs from "fs";
import axios from "axios";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";
import { wrapText } from "@uschi/shared";
import { decodeXmlEntities } from "./newsticker.js";
import { sanitizeForDisplay } from "./kidsnews.js";

/**
 * WordOfTheDay (issue #24): the DWDS "Artikel des Tages" word of the day
 * on the LED matrix. The word centered in spleen-6x12 (the middle size),
 * below it the definition (first paragraph of the feed entry) as static
 * wrapped flow text in 5x8 - no ticker, the text just stands there, the
 * lines that do not fit the area are clipped.
 *
 * The Atom feed is fetched once a day and parsed locally (plain regex, no
 * XML dependency). The current word is cached in a JSON file (the KidsNews
 * pattern), so a cold start shows the last word before the first fetch
 * succeeds. When neither cache nor network provide a word, the locally
 * maintained fallback (display/data/wordoftheday.json, the lesson-plans
 * pattern) cycles by day of the year. A failed fetch keeps the last word
 * - guarded like every fetcher, it can never kill the display child
 * (ADR-0001 / #17).
 */

export const DEFAULT_WORD_OF_THE_DAY_URL = "https://www.dwds.de/api/feed/adt";

const FETCH_MS = 24 * 60 * 60 * 1000; // the word of the day changes once a day
const BLOCK_GAP = 3; // px between the word block and the meaning block

/** What the display shows: one word plus its definition line. */
export interface WordOfTheDayEntry {
  word: string;
  meaning: string;
}

/**
 * Every <entry> of the DWDS Atom feed: the <title> is the word, the first
 * <p> of the xhtml <content> is the definition. Nested tags and entities
 * are stripped and decoded; the result is display-sanitized (Latin-1).
 */
export function parseAtomEntries(xml: string): WordOfTheDayEntry[] {
  const entries = xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) ?? [];
  const parsed: WordOfTheDayEntry[] = [];
  for (const entry of entries) {
    const word = decodeXmlEntities(stripCdata(capture(entry, "title"))).trim();
    let meaning = decodeXmlEntities(stripTags(firstParagraph(capture(entry, "content"))))
      .replace(/\s+/g, " ")
      .trim();
    // the feed's definition paragraph repeats the word ("Türchen, das: ...")
    // - the matrix already shows the word in its own line, strip the prefix
    if (meaning.startsWith(`${word}:`)) {
      meaning = meaning.slice(word.length + 1).trim();
    }
    if (word) {
      parsed.push({
        word: sanitizeForDisplay(word),
        meaning: sanitizeForDisplay(meaning),
      });
    }
  }
  return parsed;
}

function capture(entry: string, tag: string): string {
  return entry.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"))?.[1] ?? "";
}

function firstParagraph(content: string): string {
  return content.match(/<p[^>]*>([\s\S]*?)<\/p>/i)?.[1] ?? content;
}

function stripTags(text: string): string {
  return text.replace(/<[^>]+>/g, "");
}

function stripCdata(text: string): string {
  return text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
}

/**
 * The offline fallback: { "entries": [{ word, meaning }, ...] }, locally
 * maintained like lesson-plans.json. The day of the year picks the entry,
 * so even without network a different word shows every day.
 */
export function pickFallbackEntry(data: unknown, dayOfYear: number): WordOfTheDayEntry | null {
  const entries = (data as { entries?: unknown })?.entries;
  if (!Array.isArray(entries) || !entries.length) {
    return null;
  }
  const index = ((dayOfYear % entries.length) + entries.length) % entries.length;
  const entry = entries[index] as { word?: unknown; meaning?: unknown } | undefined;
  if (!entry || typeof entry.word !== "string" || !entry.word.trim()) {
    return null;
  }
  return {
    word: sanitizeForDisplay(entry.word.trim()),
    meaning: sanitizeForDisplay(typeof entry.meaning === "string" ? entry.meaning.trim() : ""),
  };
}

function dayOfYear(date: Date): number {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  return Math.floor((date.getTime() - start) / (24 * 60 * 60 * 1000));
}

/**
 * WordOfTheDayService: fetch + parse + cache for the module. One instance
 * per module factory call, like every other service (ADR-0001 guarantees
 * only one display child runs at a time).
 */
export class WordOfTheDayService {
  private url: string;
  private cacheFile: string;
  private fallbackFile: string | undefined;
  private fetcher: (url: string) => Promise<string>;
  private current: WordOfTheDayEntry | null = null;
  private updater: NodeJS.Timeout | null = null;

  constructor(options: {
    url: string;
    cacheFile: string;
    fallbackFile?: string;
    fetcher?: (url: string) => Promise<string>;
  }) {
    this.url = options.url;
    this.cacheFile = options.cacheFile;
    this.fallbackFile = options.fallbackFile;
    this.fetcher = options.fetcher ?? defaultAtomFetch;
    // the cache doubles as offline fallback: it carries the last word, so
    // a cold start without network still shows yesterday's word
    this.current = this.loadCache() ?? this.loadFallback();
  }

  /** The current word of the day, display-sanitized; null when offline. */
  entry(): WordOfTheDayEntry | null {
    return this.current;
  }

  async start(): Promise<void> {
    await this.update();
    // idempotent: a second start() replaces the old interval
    if (this.updater) {
      clearInterval(this.updater);
    }
    this.updater = setInterval(() => void this.update(), FETCH_MS);
  }

  stop(): void {
    if (this.updater) {
      clearInterval(this.updater);
      this.updater = null;
    }
  }

  private async update(): Promise<void> {
    try {
      const entries = parseAtomEntries(await this.fetcher(this.url));
      if (!entries.length) {
        console.warn("[WordOfTheDay] feed fetched but no entries, keeping last state");
        return;
      }
      this.current = entries[0];
      this.persistCache();
    } catch (error: any) {
      console.error("[WordOfTheDay] update failed, keeping last state:", error?.message ?? error);
    }
  }

  private loadCache(): WordOfTheDayEntry | null {
    try {
      const cached = JSON.parse(fs.readFileSync(this.cacheFile, "utf8"));
      if (typeof cached?.word === "string" && cached.word.trim()) {
        return {
          word: cached.word,
          meaning: typeof cached.meaning === "string" ? cached.meaning : "",
        };
      }
    } catch {
      // no cache yet: fall through to the seed file
    }
    return null;
  }

  private persistCache(): void {
    if (!this.current) {
      return;
    }
    try {
      fs.writeFileSync(
        this.cacheFile,
        JSON.stringify({ ...this.current, fetchedAt: new Date().toISOString() }, null, 2)
      );
    } catch (error: any) {
      console.error("[WordOfTheDay] cache write failed:", error?.message ?? error);
    }
  }

  private loadFallback(): WordOfTheDayEntry | null {
    if (!this.fallbackFile) {
      return null;
    }
    try {
      return pickFallbackEntry(
        JSON.parse(fs.readFileSync(this.fallbackFile, "utf8")),
        dayOfYear(new Date())
      );
    } catch {
      return null; // no seed file either: the module shows its offline note
    }
  }
}

/**
 * WordOfTheDayModule: the standalone display route. The word centered on
 * top in spleen-6x12 (the middle size), below it the definition as static
 * wrapped flow text in 5x8 (the kidsnews teaser pattern) - everything is
 * static, the default 1 Hz clock drives it, no FRAME_MS entry needed.
 */
export class WordOfTheDayModule implements Module {
  readonly name = "wordoftheday";
  private service: WordOfTheDayService;
  private wordFont: FontInstance;
  private textFont: FontInstance;

  constructor(
    service: WordOfTheDayService,
    fonts: { wordFont: FontInstance; textFont: FontInstance }
  ) {
    this.service = service;
    this.wordFont = fonts.wordFont;
    this.textFont = fonts.textFont;
  }

  async start(): Promise<void> {
    await this.service.start();
  }

  stop(): void {
    this.service.stop();
  }

  draw(renderer: Renderer, area: DrawArea): void {
    renderer.fgColor(0xffffff);
    const entry = this.service.entry();
    if (!entry) {
      renderer.font(this.textFont).drawText("Wort des Tages offline", area.x + 2, area.y + 2);
      return;
    }

    const maxWidth = area.width - 4;
    // a word that outgrows the 6x12 line degrades to the 5x8 line instead
    // of overflowing the panel - wrapText keeps long tokens intact
    const font =
      this.wordFont.stringWidth(entry.word) <= maxWidth ? this.wordFont : this.textFont;

    // the word block: centered wrapped lines (the kidsnews headline pattern)
    let y = area.y;
    for (const line of wrapText(entry.word, font, maxWidth)) {
      const x =
        area.x + 2 + Math.max(0, Math.floor((maxWidth - font.stringWidth(line)) / 2));
      renderer.font(font).drawText(line, x, y);
      y += font.height() + 1;
    }

    // the meaning block: static left-aligned flow text (the kidsnews
    // teaser pattern), clipped to whatever height remains
    y += BLOCK_GAP;
    const lineHeight = this.textFont.height() + 2;
    const maxLines = Math.max(0, Math.floor((area.y + area.height - y) / lineHeight));
    for (const line of wrapText(entry.meaning, this.textFont, maxWidth).slice(0, maxLines)) {
      renderer.font(this.textFont).drawText(line, area.x + 2, y);
      y += lineHeight;
    }
  }
}

async function defaultAtomFetch(url: string): Promise<string> {
  const response = await axios.get(url, { responseType: "text" });
  return response.data as string;
}
