import axios from "axios";
import { Renderer, FontInstance } from "@uschi/renderer";
import { parseRssTitles, sourceNameFromUrl } from "./newsticker";

/**
 * FooterTicker: the 10 px footer line under the module content - one
 * endless band of the route's top RSS headlines, scrolling at 2 px per
 * frame. One instance per display child; configured per module via
 * NEWS_FOOTER_<MODULE>=<feed-url> (see display/src/index.ts).
 * Guarded like every fetcher: a failed fetch keeps the last headlines,
 * it can never kill the display child (ADR-0001 / #17).
 */

const FETCH_MS = 15 * 60 * 1000;
const FRAME_MS = 100; // the footer lifts slow modules up to this rate
const SCROLL_PX = 2; // per frame
const HEADLINES_IN_BAND = 3;
const SEPARATOR = " +++ ";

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
    this.source = sourceNameFromUrl(rssUrl);
    await this.update(rssUrl);
    this.updater = setInterval(() => void this.update(rssUrl), FETCH_MS);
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

  private async update(rssUrl: string): Promise<void> {
    try {
      const titles = parseRssTitles(await this.fetcher(rssUrl));
      if (titles.length) {
        this.headlines = titles;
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
