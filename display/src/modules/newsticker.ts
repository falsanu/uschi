import axios from "axios";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";
import { wrapText } from "@uschi/shared";

/**
 * NewsTicker: headlines of an RSS feed as centered flow text on the LED
 * matrix. Each headline is word-wrapped into centered lines and held for
 * HOLD_DRAWS seconds, then fades out and the next one fades in (the fade
 * runs on 20 ms frames like the imageslider, the hold on the 1 Hz clock).
 * The feed is fetched on an interval and parsed locally (plain regex, no
 * XML dependency); a failed fetch keeps the last headlines - guarded like
 * the other fetchers, it can never kill the display child (ADR-0001 / #17).
 */

export const DEFAULT_NEWS_RSS_URL = "https://www.tagesschau.de/xml/rss2/";

const FETCH_MS = 15 * 60 * 1000; // headlines do not change faster
const FADE_FRAME_MS = 20;
const FADE_FRAMES = 25; // ~500 ms fade at FADE_FRAME_MS
const HOLD_MS = 5000; // wall-clock hold per headline, frame-rate independent

/** Every <item> title of an RSS document, entities decoded. */
export function parseRssTitles(xml: string): string[] {
  const items = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? [];
  const titles: string[] = [];
  for (const item of items) {
    const match = item.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (!match) {
      continue;
    }
    const title = decodeXmlEntities(stripCdata(match[1])).trim();
    if (title) {
      titles.push(title);
    }
  }
  return titles;
}

function stripCdata(text: string): string {
  return text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
}

export function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

/** Short source label from the feed host: www.tagesschau.de -> tagesschau. */
export function sourceNameFromUrl(url: string): string {
  try {
    const host = new URL(url).hostname;
    return host.replace(/^www\./, "").split(".")[0];
  } catch {
    return "rss";
  }
}

export class NewstickerModule implements Module {
  readonly name = "newsticker";
  private rssUrl: string;
  private font: FontInstance;
  private sourceFont: FontInstance | undefined;
  private source: string;
  private headlines: string[] = [];
  private index = 0;
  private phase: "hold" | "out" | "in" = "in";
  private holdStartedAt: number | null = null;
  private fadeFrame = 0;
  private updater: NodeJS.Timeout | null = null;
  private fetcher: () => Promise<string>;

  constructor(
    rssUrl: string,
    font: FontInstance,
    sourceFont?: FontInstance,
    fetcher?: () => Promise<string>
  ) {
    this.rssUrl = rssUrl;
    this.font = font;
    this.sourceFont = sourceFont;
    this.source = sourceNameFromUrl(rssUrl);
    this.fetcher = fetcher ?? (() => defaultRssFetch(rssUrl));
  }

  async start(): Promise<void> {
    if (!this.rssUrl) {
      console.log("[NewsTicker] not configured");
      return;
    }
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
      const titles = parseRssTitles(await this.fetcher());
      if (titles.length) {
        this.headlines = titles;
      }
    } catch (error: any) {
      console.error("[NewsTicker] update failed, keeping last headlines:", error?.message ?? error);
    }
  }

  preferredFrameMs(): number {
    // fast while fading, the 1 Hz hold otherwise
    return this.phase === "hold" ? 1000 : FADE_FRAME_MS;
  }

  draw(renderer: Renderer, area: DrawArea): void {
    renderer.fgColor(0xffffff);
    if (!this.headlines.length) {
      if (this.sourceFont) {
        renderer.font(this.sourceFont).drawText("News offline", area.x + 2, area.y + 2);
      }
      return;
    }
    if (this.sourceFont) {
      renderer.font(this.sourceFont).drawText(this.source, area.x + 2, area.y + 2);
    }

    // pick the headline before advancing the phase: the last fade-out
    // frame still shows the old one, the first fade-in frame the new one
    const headline = this.headlines[this.index % this.headlines.length];
    const alpha = this.advancePhase();
    const gray = Math.round(255 * alpha);
    renderer
      .font(this.font)
      .fgColor((gray << 16) | (gray << 8) | gray);

    const maxWidth = area.width - 4;
    const lines = wrapText(headline, this.font, maxWidth);
    const lineHeight = this.font.height() + 1;
    let y = area.y + Math.max(0, Math.floor((area.height - lines.length * lineHeight) / 2));
    for (const line of lines) {
      const x = area.x + Math.max(0, Math.floor((maxWidth - this.font.stringWidth(line)) / 2));
      renderer.drawText(line, x, y);
      y += lineHeight;
    }
  }

  /** 1 while held; fades 1 -> 0 (out) then 0 -> 1 (in) between headlines. */
  private advancePhase(): number {
    if (this.phase === "hold") {
      // wall-clock hold: frames are not a time unit (see RotationModule)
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
