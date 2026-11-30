import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import {
  NewstickerModule,
  parseRssTitles,
  decodeXmlEntities,
  sourceNameFromUrl,
  DEFAULT_NEWS_RSS_URL,
} from "../src/modules/newsticker";

const font = { stringWidth: (t: string) => t.length * 5, height: () => 8 };
const smallFont = { stringWidth: (t: string) => t.length * 3, height: () => 6 };
const area = { x: 3, y: 27, width: 186, height: 82 };

const FEED = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  "<rss version=\"2.0\"><channel>",
  "<title>tagesschau - nichtsdestotrotz</title>",
  "<item><title>Erste &amp; wichtige Schlagzeile</title></item>",
  "<item><title><![CDATA[Zweite &lt;b&gt;fette&lt;/b&gt; Schlagzeile]]></title></item>",
  "<item><link>ein Titel fehlt hier</link></item>",
  "</channel></rss>",
].join("\n");

/** Injectable fetcher; every started module is stopped after its test. */
const started: NewstickerModule[] = [];
async function startModule(fetcher: () => Promise<string>): Promise<NewstickerModule> {
  const module = new NewstickerModule(DEFAULT_NEWS_RSS_URL, font, smallFont, fetcher);
  await module.start();
  started.push(module);
  return module;
}

afterEach(() => {
  while (started.length) {
    started.pop()?.stop();
  }
});

describe("parseRssTitles", () => {
  it("extracts the item titles, not the channel title", () => {
    expect(parseRssTitles(FEED)).toEqual([
      "Erste & wichtige Schlagzeile",
      "Zweite <b>fette</b> Schlagzeile",
    ]);
  });

  it("decodes named and numeric XML entities", () => {
    expect(decodeXmlEntities("&#196;pfel &amp; Birnen")).toBe("Äpfel & Birnen");
    expect(decodeXmlEntities("&quot;Hallo&quot;")).toBe('"Hallo"');
  });

  it("returns an empty list for a feed without items", () => {
    expect(parseRssTitles("<rss><channel><title>x</title></channel></rss>")).toEqual([]);
  });
});

describe("sourceNameFromUrl", () => {
  it("derives a short label from the feed host", () => {
    expect(sourceNameFromUrl(DEFAULT_NEWS_RSS_URL)).toBe("tagesschau");
    expect(sourceNameFromUrl("https://www.example.co.uk/feed.xml")).toBe("example");
    expect(sourceNameFromUrl("not a url")).toBe("rss");
  });
});

describe("NewstickerModule", () => {
  it("draws the source and the first headline", async () => {
    const module = await startModule(async () => FEED);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).toContain("tagesschau");
    expect(renderer.textOps.map((op) => op.text)).toContain("Erste & wichtige Schlagzeile");
    // starts in the fade-in phase at the fast frame rate
    expect(module.preferredFrameMs()).toBe(20);
  });

  it("wraps long headlines into centered flow text", async () => {
    const longFeed =
      "<rss><channel><item><title>Die Bundeskanzlerin besucht heute die Stadt um eine wichtige Vereinbarung zu unterzeichnen</title></item></channel></rss>";
    const module = await startModule(async () => longFeed);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    const textOps = renderer.textOps.slice(1); // drop the source label
    expect(textOps.length).toBeGreaterThan(1); // wrapped, not one long line
    expect(textOps.map((op) => op.text).join(" ")).toBe(
      "Die Bundeskanzlerin besucht heute die Stadt um eine wichtige Vereinbarung zu unterzeichnen"
    );
    // centered: lines do not start at the left edge
    for (const op of textOps) {
      expect(op.x).toBeGreaterThan(area.x);
    }
    // vertical: the block sits inside the content area
    const last = textOps[textOps.length - 1];
    expect(last.y).toBeLessThan(area.y + area.height);
  });

  it("holds a headline for 5 s, fades out, then fades the next one in", async () => {
    const module = await startModule(async () => FEED);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(0);
      // initial fade-in (25 frame-based draws): all show headline 1
      const initial = new MemoryRenderer();
      for (let i = 0; i < 25; i++) {
        module.draw(initial, area as any);
      }
      expect(initial.textOps.map((op) => op.text)).not.toContain(
        "Zweite <b>fette</b> Schlagzeile"
      );
      // hold: wall clock, headline 1 until 5 s have passed
      const hold = new MemoryRenderer();
      module.draw(hold, area as any); // starts the hold clock
      vi.setSystemTime(4999);
      module.draw(hold, area as any);
      expect(hold.textOps.map((op) => op.text)).not.toContain(
        "Zweite <b>fette</b> Schlagzeile"
      );
      // the draw at t=5000 is the hold -> out transition (alpha 1, no
      // out frame); the 25 out frames follow on the old headline
      vi.setSystemTime(5000);
      module.draw(new MemoryRenderer(), area as any);
      const out = new MemoryRenderer();
      for (let i = 0; i < 25; i++) {
        module.draw(out, area as any);
      }
      expect(out.textOps.map((op) => op.text)).not.toContain(
        "Zweite <b>fette</b> Schlagzeile"
      );
      // fade in (25 frames) on the new headline, dimmed mid-way
      const midFade = new MemoryRenderer();
      for (let i = 0; i < 12; i++) {
        module.draw(midFade, area as any);
      }
      expect(midFade.textOps.map((op) => op.text)).toContain("Zweite <b>fette</b> Schlagzeile");
      expect(midFade.readFgColor()).toBeGreaterThan(0);
      expect(midFade.readFgColor()).toBeLessThan(0xffffff);
      // fade complete: full white, back to hold
      const done = new MemoryRenderer();
      for (let i = 0; i < 14; i++) {
        module.draw(done, area as any);
      }
      expect(done.readFgColor()).toBe(0xffffff);
      expect(module.preferredFrameMs()).toBe(1000);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows News offline when no headlines were ever loaded", async () => {
    const module = await startModule(async () => {
      throw new Error("feed down");
    });
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).toContain("News offline");
  });

  it("keeps the last headlines when a fetch fails later", async () => {
    let fail = false;
    const module = await startModule(async () => {
      if (fail) {
        throw new Error("offline");
      }
      return FEED;
    });
    fail = true;
    await module.start(); // second poll hits the guard
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).toContain("Erste & wichtige Schlagzeile");
  });
});
