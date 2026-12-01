import axios from "axios";
import { Renderer, FontInstance } from "@uschi/renderer";
import { parseRssTitles, sourceNameFromUrl } from "./newsticker.js";

/**
 * FooterTicker: the 10 px footer line under the module content - one
 * endless band of the route's top headlines, scrolling at 2 px per frame.
 * One instance per display child. Two sources, configured per module in
 * display/src/index.ts: an RSS feed (NEWS_FOOTER_<MODULE>=<feed-url>)
 * or translated kids news headlines (KIDSNEWS_FOOTER_<MODULE>=true).
 * Guarded like every fetcher: a failed fetch keeps the last headlines,
 * it can never kill the display child (ADR-0001 / #17).
 */

const FETCH_MS = 15 * 60 * 1000;
const FRAME_MS = 100; // the footer lifts slow modules up to this rate
const SCROLL_PX = 2; // per frame
const HEADLINES_IN_BAND = 3;
const SEPARATOR = " +++ ";

/** A headlines source: a source label plus the headlines to band together. */
export interface HeadlinesSource {
  source: string;
  headlines: string[];
}

/** Anything that can supply headlines on demand, refreshed on FETCH_MS. */
export type HeadlinesProvider = () => Promise<HeadlinesSource>;

export class FooterTickerWidget {
  private font: FontInstance;
  private source = "";
  private headlines: string[] = [];
  private offset = 0;
  private updater: NodeJS.Timeout | null = null;
  private fetcher: (url: string) => Promise<string>;

  constructor(font: FontInstance, fetcher?: (url: string) => Promise<string>) {
    this.font = font;
    this.fetcher = fetcher ?? defaultRssFetch;
  }

  async start(rssUrl: string): Promise<void> {
    await this.startWithProvider(async () => ({
      source: sourceNameFromUrl(rssUrl),
      headlines: parseRssTitles(await this.fetcher(rssUrl)),
    }));
  }

  /** Alternative source: translated kids news or any other headlines feed. */
  async startWithProvider(provider: HeadlinesProvider): Promise<void> {
    await this.refresh(provider);
    // idempotent: a second start replaces the old interval
    if (this.updater) {
      clearInterval(this.updater);
    }
    this.updater = setInterval(() => void this.refresh(provider), FETCH_MS);
  }

  stop(): void {
    if (this.updater) {
      clearInterval(this.updater);
      this.updater = null;
    }
  }

  preferredFrameMs(): number {
    return FRAME_MS;
  }

  private async refresh(provider: HeadlinesProvider): Promise<void> {
    try {
      const { source, headlines } = await provider();
      if (source) {
        this.source = source;
      }
      if (headlines.length) {
        this.headlines = headlines;
      }
    } catch (error: any) {
      console.error("[FooterTicker] update failed, keeping last headlines:", error?.message ?? error);
    }
  }

  /** The endless band text: the top headlines, source-prefixed, looping. */
  band(): string {
    const headlines = this.headlines.slice(0, HEADLINES_IN_BAND);
    return (
      headlines.map((headline) => `${this.source}: ${headline}`).join(SEPARATOR) + SEPARATOR
    );
  }

  draw(renderer: Renderer, x: number, y: number, width: number): void {
    if (!this.headlines.length) {
      return; // nothing loaded (yet): the footer stays dark
    }
    const band = this.band();
    const cycle = this.font.stringWidth(band) + width;
    this.offset = (this.offset + SCROLL_PX) % cycle;
    // enters at the right edge, travels left, wraps seamlessly
    const drawX = x + width - this.offset;
    renderer.font(this.font).fgColor(0xffffff).drawText(band, drawX, y);
  }
}

async function defaultRssFetch(rssUrl: string): Promise<string> {
  const response = await axios.get(rssUrl, { responseType: "text" });
  return response.data as string;
}
