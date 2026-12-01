import * as fs from "fs";
import axios from "axios";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";
import { wrapText } from "@uschi/shared";
import { decodeXmlEntities } from "./newsticker.js";
import { MistralClient } from "../mistral.js";

/**
 * KidsNews (issue #35): international kids news from BBC Newsround,
 * headlines and teasers translated to German by the Mistral API, shown on
 * the LED matrix. One screen per entry: translated headline (spleen-6x12,
 * the middle size) above the translated teaser (4x6), held for HOLD_MS,
 * then a fade to the next entry - the render rhythm is the newsticker's,
 * on 20 ms fade frames and a wall-clock hold.
 *
 * The feed mixes articles and videos: only /articles/ items are shown, the
 * recurring "Watch Newsround" stream and /videos/ items are skipped (a
 * LED matrix cannot follow a video link). Translations are cached by guid
 * in a JSON file, so a poll translates only new entries and a reboot
 * costs nothing; a failed fetch or translation keeps the last state -
 * guarded like every fetcher, it can never kill the display child
 * (ADR-0001 / #17). When the API is unavailable the English originals
 * are shown instead.
 */

export const DEFAULT_KIDSNEWS_RSS_URL = "https://feeds.bbci.co.uk/newsround/rss.xml";

const FETCH_MS = 15 * 60 * 1000; // kids news does not change faster
const MAX_ENTRIES = 15; // newest articles the module cycles through
const FADE_FRAME_MS = 20;
const FADE_FRAMES = 25; // ~500 ms fade at FADE_FRAME_MS
const HOLD_MS = 10 * 1000; // headline + teaser need longer than a headline alone
const TITLE_GAP = 4; // px between the headline block and the teaser block
const MAX_TITLE_LINES = 3; // the teaser needs the remaining area height

/** One feed entry after parsing and filtering. */
export interface KidsNewsItem {
  guid: string;
  title: string;
  description: string;
}

/** What the display shows: translated when available, English otherwise. */
export interface KidsNewsEntry {
  title: string;
  teaser: string;
}

/** One cache record: an entry plus its translation, in feed order. */
interface KidsNewsCacheEntry {
  guid: string;
  originalTitle: string;
  originalTeaser: string;
  title: string;
  teaser: string;
  fetchedAt: number;
}

type KidsNewsCache = KidsNewsCacheEntry[];

/** Batch translation of items, same order and length as the input. */
export type KidsNewsTranslator = (items: KidsNewsItem[]) => Promise<KidsNewsEntry[]>;

/** Every <item> of an RSS document with guid, title and description. */
export function parseKidsNewsItems(xml: string): KidsNewsItem[] {
  const items = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? [];
  const parsed: KidsNewsItem[] = [];
  for (const item of items) {
    const guid = decodeXmlEntities(stripCdata(capture(item, "guid"))).trim();
    const title = decodeXmlEntities(stripCdata(capture(item, "title"))).trim();
    const description = decodeXmlEntities(stripCdata(capture(item, "description"))).trim();
    if (guid && title) {
      parsed.push({ guid, title, description });
    }
  }
  return parsed;
}

function capture(item: string, tag: string): string {
  return item.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"))?.[1] ?? "";
}

function stripCdata(text: string): string {
  return text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
}

/**
 * The articles worth showing: real articles (guid path /articles/, not the
 * recurring /videos/ and "Watch Newsround" stream items) with actual
 * content - title longer than a stub, description not empty. Discarded
 * items are logged for the operator, as the issue demands.
 */
export function selectRelevantItems(items: KidsNewsItem[]): KidsNewsItem[] {
  const relevant: KidsNewsItem[] = [];
  for (const item of items) {
    if (!item.guid.includes("/articles/")) {
      continue; // videos and stream duplicates: nothing to read on a matrix
    }
    if (item.title.startsWith("Watch Newsround")) {
      continue;
    }
    if (item.title.length <= 10 || !item.description) {
      console.warn("[KidsNews] discarding entry without content:", item.title || item.guid);
      continue;
    }
    relevant.push(item);
  }
  return relevant;
}

const TRANSLATION_SYSTEM_PROMPT = [
  "Du übersetzt britische Kindernachrichten (BBC Newsround, Zielgruppe 6-12 Jahre) ins Deutsche für eine Anzeige.",
  "Kindgerecht: kurze einfache Sätze, gängige deutsche Wörter, Fachbegriffe und Kulturbezüge kurz erklärt statt wörtlich übernommen.",
  "Keine Verniedlichung, keine Kürzungen, keine Anführungszeichen, keine Gedankenstriche - nur normale Bindestriche und Kommas.",
  "Du erhältst ein JSON-Array mit title und teaser Objekten.",
  "Antworte ausschließlich mit einem JSON-Array gleicher Länge und Reihenfolge:",
  '[{"title": "übersetzte Überschrift", "teaser": "übersetzter Teaser"}, ...]',
].join(" ");

/**
 * The matrix fonts ship Latin-1 only: typographic quotes, dashes and
 * apostrophes have no glyphs and would silently vanish (stringWidth
 * counts them as 0). Replaced with their Latin-1 lookalikes or dropped.
 */
export function sanitizeForDisplay(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'") // typographic apostrophes -> ASCII
    .replace(/[\u201E\u201C\u201D\u201F\u201A\u00AB\u00BB]/g, "") // quotation marks: gone
    .replace(/[\u2013\u2014\u2012\u2015]/g, "-") // dashes -> hyphen
    .replace(/\u2026/g, "...") // ellipsis
    .replace(/\u00A0/g, " ")
    .replace(/[\u0100-\uFFFF]/g, ""); // anything else beyond Latin-1: gone
}

/**
 * The batch translation of one poll: a single chat call for all items.
 * Extracted as its own export so the fragile part - pulling structured
 * data out of a model reply - is testable without any network.
 */
export async function translateWithMistral(items: KidsNewsItem[]): Promise<KidsNewsEntry[]> {
  const client = new MistralClient();
  if (!client.configured()) {
    throw new Error("MISTRAL_API_KEY not set");
  }
  const reply = await client.chat({
    system: TRANSLATION_SYSTEM_PROMPT,
    user: JSON.stringify(items.map((item) => ({ title: item.title, teaser: item.description }))),
  });
  return parseTranslationReply(reply, items.length);
}

/** Robust JSON extraction: tolerates code fences and surrounding prose. */
export function parseTranslationReply(reply: string, expected: number): KidsNewsEntry[] {
  const start = reply.indexOf("[");
  const end = reply.lastIndexOf("]");
  if (start < 0 || end <= start) {
    throw new Error(`no JSON array in translation reply: ${reply.slice(0, 120)}`);
  }
  const data = JSON.parse(reply.slice(start, end + 1));
  if (!Array.isArray(data) || data.length !== expected) {
    throw new Error(`translation reply has ${Array.isArray(data) ? data.length : "no"} entries, expected ${expected}`);
  }
  return data.map((entry: any) => ({
    title: String(entry?.title ?? "").trim(),
    teaser: String(entry?.teaser ?? "").trim(),
  }));
}

/**
 * KidsNewsService: fetch + filter + batch translate + cache, shared by the
 * standalone module and the footer ticker (each display child builds its
 * own instance; ADR-0001 guarantees only one child runs at a time).
 */
export class KidsNewsService {
  private rssUrl: string;
  private cacheFile: string;
  private fetcher: (url: string) => Promise<string>;
  private translate: KidsNewsTranslator;
  private cache: KidsNewsCache = [];
  private items: KidsNewsItem[] = [];
  private updater: NodeJS.Timeout | null = null;

  constructor(options: {
    rssUrl: string;
    cacheFile: string;
    fetcher?: (url: string) => Promise<string>;
    translate?: KidsNewsTranslator;
  }) {
    this.rssUrl = options.rssUrl;
    this.cacheFile = options.cacheFile;
    this.fetcher = options.fetcher ?? defaultRssFetch;
    this.translate = options.translate ?? translateWithMistral;
    // the cache doubles as offline fallback: it carries the original
    // entries, so a cold start without network still has headlines
    this.cache = this.loadCache();
    this.items = this.cache.map((entry) => ({
      guid: entry.guid,
      title: entry.originalTitle,
      description: entry.originalTeaser,
    }));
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

  /**
   * The newest entries, translated when a cached translation exists,
   * English originals otherwise. Feed order = newest first. Both are
   * sanitized for the Latin-1 matrix fonts.
   */
  headlines(max = MAX_ENTRIES): KidsNewsEntry[] {
    const cache = new Map(this.cache.map((entry) => [entry.guid, entry]));
    return this.items.slice(0, max).map((item) => {
      const cached = cache.get(item.guid);
      return cached
        ? { title: sanitizeForDisplay(cached.title), teaser: sanitizeForDisplay(cached.teaser) }
        : { title: sanitizeForDisplay(item.title), teaser: sanitizeForDisplay(item.description) };
    });
  }

  private async update(): Promise<void> {
    try {
      const xml = await this.fetcher(this.rssUrl);
      const items = selectRelevantItems(parseKidsNewsItems(xml));
      if (!items.length) {
        console.warn("[KidsNews] feed fetched but no relevant articles, keeping last state");
        return;
      }
      this.items = items;
      const translated = await this.translateMissing(items);
      // the cache follows the feed: current entries in feed order, gone
      // entries pruned, new translations merged in
      this.cache = items
        .map((item) => translated.get(item.guid))
        .filter((entry): entry is KidsNewsCacheEntry => Boolean(entry));
      this.persistCache();
    } catch (error: any) {
      console.error("[KidsNews] update failed, keeping last state:", error?.message ?? error);
    }
  }

  /**
   * One batch call for everything not yet translated. Returns the cache
   * entries after the poll: previously cached translations kept as they
   * are, new ones added. On failure nothing is added - the entries stay
   * untranslated (English fallback at read time) and are retried on the
   * next poll.
   */
  private async translateMissing(items: KidsNewsItem[]): Promise<Map<string, KidsNewsCacheEntry>> {
    const translated = new Map(this.cache.map((entry) => [entry.guid, entry]));
    const missing = items.filter((item) => !translated.has(item.guid));
    if (!missing.length) {
      return translated;
    }
    try {
      const translations = await this.translate(missing);
      const now = Date.now();
      missing.forEach((item, i) => {
        const translation = translations[i];
        if (translation?.title && translation?.teaser) {
          translated.set(item.guid, {
            guid: item.guid,
            originalTitle: item.title,
            originalTeaser: item.description,
            title: translation.title,
            teaser: translation.teaser,
            fetchedAt: now,
          });
        }
      });
      console.log(`[KidsNews] translated ${missing.length} new entr${missing.length === 1 ? "y" : "ies"}`);
    } catch (error: any) {
      console.error(
        `[KidsNews] translation of ${missing.length} entries failed, showing originals:`,
        error?.message ?? error
      );
    }
    return translated;
  }

  private loadCache(): KidsNewsCache {
    try {
      const cache = JSON.parse(fs.readFileSync(this.cacheFile, "utf8"));
      if (!Array.isArray(cache)) {
        return [];
      }
      return cache.filter(
        (entry: any) =>
          typeof entry?.guid === "string" &&
          typeof entry?.originalTitle === "string" &&
          typeof entry?.title === "string"
      );
    } catch {
      return []; // no cache yet: everything starts untranslated
    }
  }

  private persistCache(): void {
    try {
      fs.writeFileSync(this.cacheFile, JSON.stringify(this.cache, null, 2));
    } catch (error: any) {
      console.error("[KidsNews] cache write failed:", error?.message ?? error);
    }
  }
}

/**
 * KidsNewsModule: the standalone display route. One entry per screen -
 * headline and teaser share the content area, the teaser is clipped to
 * whatever height remains.
 */
export class KidsNewsModule implements Module {
  readonly name = "kidsnews";
  private service: KidsNewsService;
  private headlineFont: FontInstance;
  private smallFont: FontInstance;
  private index = 0;
  private phase: "hold" | "out" | "in" = "in";
  private holdStartedAt: number | null = null;
  private fadeFrame = 0;

  constructor(
    service: KidsNewsService,
    fonts: { headlineFont: FontInstance; smallFont: FontInstance }
  ) {
    this.service = service;
    this.headlineFont = fonts.headlineFont;
    this.smallFont = fonts.smallFont;
  }

  async start(): Promise<void> {
    await this.service.start();
  }

  preferredFrameMs(): number {
    // fast while fading, the 1 Hz hold otherwise
    return this.phase === "hold" ? 1000 : FADE_FRAME_MS;
  }

  draw(renderer: Renderer, area: DrawArea): void {
    renderer.fgColor(0xffffff);
    const entries = this.service.headlines();
    if (!entries.length) {
      renderer.font(this.smallFont).drawText("Kids-News offline", area.x + 2, area.y + 2);
      return;
    }

    // pick the entry before advancing the phase: the last fade-out frame
    // still shows the old one, the first fade-in frame the new one
    const entry = entries[this.index % entries.length];
    const alpha = this.advancePhase();
    const gray = Math.round(255 * alpha);
    renderer.fgColor((gray << 16) | (gray << 8) | gray);

    const maxWidth = area.width - 4;
    const titleLines = wrapText(entry.title, this.headlineFont, maxWidth).slice(0, MAX_TITLE_LINES);
    const titleLineHeight = this.headlineFont.height() + 1;
    let y = area.y;
    for (const line of titleLines) {
      const x = area.x + Math.max(0, Math.floor((maxWidth - this.headlineFont.stringWidth(line)) / 2));
      renderer.font(this.headlineFont).drawText(line, x, y);
      y += titleLineHeight;
    }

    y += TITLE_GAP;
    const teaserLines = wrapText(entry.teaser, this.smallFont, maxWidth);
    // one px more than the glyph height: the 4x6 lines read cramped at +0
    const teaserLineHeight = this.smallFont.height() + 2;
    const maxTeaserLines = Math.max(0, Math.floor((area.y + area.height - y) / teaserLineHeight));
    for (const line of teaserLines.slice(0, maxTeaserLines)) {
      renderer.font(this.smallFont).drawText(line, area.x, y);
      y += teaserLineHeight;
    }
  }

  /** 1 while held; fades 1 -> 0 (out) then 0 -> 1 (in) between entries. */
  private advancePhase(): number {
    if (this.phase === "hold") {
      const now = Date.now();
      if (this.holdStartedAt === null) {
        this.holdStartedAt = now;
      } else if (now - this.holdStartedAt >= HOLD_MS) {
        this.phase = "out";
        this.fadeFrame = 0;
      }
      return 1;
    }
    if (this.phase === "out") {
      const alpha = 1 - this.fadeFrame / FADE_FRAMES;
      this.fadeFrame++;
      if (this.fadeFrame >= FADE_FRAMES) {
        this.index++;
        this.phase = "in";
        this.fadeFrame = 0;
      }
      return alpha;
    }
    const alpha = this.fadeFrame / FADE_FRAMES;
    this.fadeFrame++;
    if (this.fadeFrame >= FADE_FRAMES) {
      this.phase = "hold";
      this.holdStartedAt = null;
    }
    return alpha;
  }
}

async function defaultRssFetch(rssUrl: string): Promise<string> {
  const response = await axios.get(rssUrl, { responseType: "text" });
  return response.data as string;
}
