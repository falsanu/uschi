import axios from "axios";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";

/**
 * NewsTicker: headlines of an RSS feed as a horizontal ticker on the
 * LED matrix. One headline per 5 s slot, the source is carried along in
 * small print. The feed is fetched on an interval and parsed locally
 * (plain regex, no XML dependency); a failed fetch keeps the last
 * headlines - guarded like the other fetchers, it can never kill the
 * display child (ADR-0001 / #17).
 */

export const DEFAULT_NEWS_RSS_URL = "https://www.tagesschau.de/xml/rss2/";

const FETCH_MS = 15 * 60 * 1000; // headlines do not change faster
const FRAME_MS = 100; // smooth scrolling, like the draw module
const FRAMES_PER_HEADLINE = 50; // 5 s per headline at FRAME_MS
const MIN_SCROLL_SPEED = 2; // px per frame, so short texts still move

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
  private frame = 0;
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
    return FRAME_MS;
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

    const slot = Math.floor(this.frame / FRAMES_PER_HEADLINE) % this.headlines.length;
    const frameInSlot = this.frame % FRAMES_PER_HEADLINE;
    this.frame++;
    const headline = this.headlines[slot];
    renderer.font(this.font);
    const y = area.y + Math.floor((area.height - this.font.height()) / 2);
    const textWidth = this.font.stringWidth(headline);
    if (textWidth <= area.width - 4) {
      renderer.drawText(headline, area.x + 2, y);
      return;
    }
    // full traversal within the 5 s slot: the text enters at the right
    // edge and leaves at the left, speed scaled to its length
    const speed = Math.max(
      MIN_SCROLL_SPEED,
      Math.ceil((textWidth + area.width) / FRAMES_PER_HEADLINE)
    );
    const x = Math.round(area.x + area.width - frameInSlot * speed);
    renderer.drawText(headline, x, y);
  }
}

async function defaultRssFetch(rssUrl: string): Promise<string> {
  const response = await axios.get(rssUrl, { responseType: "text" });
  return response.data as string;
}
