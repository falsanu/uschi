import * as fs from "fs";
import axios from "axios";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";
import { wrapText } from "@uschi/shared";

/**
 * JokeOfTheDay: one joke per day on the LED matrix, the fun pendant to
 * the Schimpfolino module. The joke pool comes from a JSON endpoint
 * (default: witzapi.de, free German jokes API) with a local fallback file
 * display/data/jokes.json (array of strings, editable without a rebuild,
 * same pattern as lesson-plans.json). The joke of the day is picked
 * deterministically from the date (hash of YYYY-MM-DD mod pool size) and
 * stays stable for the whole day, even when the endpoint serves a fresh
 * random pool on the next poll. Short jokes sit as a centered static
 * block; jokes too tall for the content area scroll horizontally (2 px
 * per frame, like the footer ticker). Guarded like every fetcher: a
 * failed fetch keeps the last state, a dead URL plus a missing fallback
 * shows a small status line - it can never kill the display child
 * (ADR-0001 / #17 / #25).
 */

export const DEFAULT_JOKE_URL = "https://witzapi.de/api/joke/?limit=10";

const FETCH_MS = 15 * 60 * 1000; // the pool does not change faster
const SCROLL_FRAME_MS = 100; // smooth horizontal scrolling
const SCROLL_PX = 2; // per frame, like the footer ticker

/**
 * The joke texts of a JSON document, in the pinned witzapi.de shape:
 * an array of { text, language } objects. Also accepted (robust against
 * schema drift, never throws): an array of strings, an array of
 * { joke: "..." } objects or a { jokes: [...] } wrapper. Anything else
 * yields an empty pool, so the caller falls back.
 */
export function parseJokes(json: string): string[] {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return []; // not even JSON (e.g. an HTML error page): fallback
  }
  return extractJokes(data);
}

function extractJokes(data: unknown): string[] {
  if (data && typeof data === "object" && Array.isArray((data as any).jokes)) {
    data = (data as any).jokes;
  }
  if (!Array.isArray(data)) {
    return [];
  }
  const jokes: string[] = [];
  for (const entry of data) {
    let text: string | null = null;
    if (typeof entry === "string") {
      text = entry;
    } else if (entry && typeof entry === "object") {
      const candidate = (entry as any).text ?? (entry as any).joke;
      if (typeof candidate === "string") {
        text = candidate;
      }
    }
    if (text && text.trim()) {
      jokes.push(text.trim());
    }
  }
  return jokes;
}

/** The local calendar day as YYYY-MM-DD (the joke is stable for it). */
export function dateKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Deterministic pool index for a day: djb2 string hash mod count. */
export function jokeIndexForDate(day: string, count: number): number {
  let hash = 5381;
  for (let i = 0; i < day.length; i++) {
    hash = ((hash * 33) ^ day.charCodeAt(i)) >>> 0;
  }
  return count > 0 ? hash % count : 0;
}

/** The jokes of the fallback file, guarded: missing or broken means none. */
function loadJokesFile(file: string): string[] {
  try {
    return extractJokes(JSON.parse(fs.readFileSync(file, "utf8")));
  } catch {
    return [];
  }
}

export class JokeOfTheDayModule implements Module {
  readonly name = "jokeoftheday";
  private font: FontInstance;
  private url: string;
  private fetcher: () => Promise<string>;
  private now: () => Date;
  private fallbackReader: () => string[];
  private pool: string[] = [];
  private joke: string | null = null;
  private day: string | null = null;
  private offset = 0;
  private scrolling = false;
  private updater: NodeJS.Timeout | null = null;

  constructor(
    font: FontInstance,
    opts: {
      url?: string;
      fallbackFile?: string;
      fetcher?: () => Promise<string>;
      fallbackReader?: () => string[];
      now?: () => Date;
    } = {}
  ) {
    this.font = font;
    this.url = opts.url ?? DEFAULT_JOKE_URL;
    this.fetcher = opts.fetcher ?? (() => defaultJokeFetch(this.url));
    this.now = opts.now ?? (() => new Date());
    this.fallbackReader =
      opts.fallbackReader ??
      (() => (opts.fallbackFile ? loadJokesFile(opts.fallbackFile) : []));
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
      const jokes = this.url ? parseJokes(await this.fetcher()) : [];
      if (jokes.length) {
        this.pool = jokes;
      }
    } catch (error: any) {
      console.error("[JokeOfTheDay] update failed, keeping last joke:", error?.message ?? error);
    }
    if (!this.pool.length) {
      this.pool = this.fallbackReader();
    }
    if (!this.pool.length) {
      return; // nothing loaded (yet): draw() shows the status line
    }
    const day = dateKey(this.now());
    // pick only when the day rolls over or nothing was picked yet: the
    // joke stays stable for the whole day, even across pool refreshes
    if (this.day !== day || this.joke === null) {
      this.day = day;
      this.joke = this.pool[jokeIndexForDate(day, this.pool.length)];
    }
  }

  preferredFrameMs(): number {
    // fast while scrolling, the 1 s static hold otherwise
    return this.scrolling ? SCROLL_FRAME_MS : 1000;
  }

  draw(renderer: Renderer, area: DrawArea): void {
    renderer.font(this.font).fgColor(0xffffff);
    if (!this.joke) {
      renderer.drawText("Witz offline", area.x + 2, area.y + 2);
      return;
    }

    const maxWidth = area.width - 4;
    const lineHeight = this.font.height() + 1;
    const lines = wrapText(this.joke, this.font, maxWidth);

    if (lines.length * lineHeight <= area.height) {
      // short joke: a centered static block, no scrolling
      this.scrolling = false;
      let y = area.y + Math.max(0, Math.floor((area.height - lines.length * lineHeight) / 2));
      for (const line of lines) {
        const x = area.x + Math.max(0, Math.floor((maxWidth - this.font.stringWidth(line)) / 2));
        renderer.drawText(line, x, y);
        y += lineHeight;
      }
      return;
    }

    // too tall for the area: scroll the joke as one horizontal band
    this.scrolling = true;
    const band = this.joke.replace(/\s+/g, " ").trim();
    const cycle = this.font.stringWidth(band) + area.width;
    this.offset = (this.offset + SCROLL_PX) % cycle;
    const y = area.y + Math.max(0, Math.floor((area.height - this.font.height()) / 2));
    renderer.drawText(band, area.x + area.width - this.offset, y);
  }
}

async function defaultJokeFetch(url: string): Promise<string> {
  const response = await axios.get(url, { responseType: "text" });
  return response.data as string;
}
