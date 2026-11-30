import { afterEach, describe, expect, it } from "vitest";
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
  });

  it("switches to the next headline every 50 draws (5s at 100ms)", async () => {
    const module = await startModule(async () => FEED);
    const renderer = new MemoryRenderer();
    for (let i = 0; i < 50; i++) {
      module.draw(renderer, area as any);
    }
    expect(renderer.textOps.map((op) => op.text)).not.toContain(
      "Zweite <b>fette</b> Schlagzeile"
    );
    const next = new MemoryRenderer();
    module.draw(next, area as any);
    expect(next.textOps.map((op) => op.text)).toContain("Zweite <b>fette</b> Schlagzeile");
  });

  it("scrolls headlines that do not fit, one step per frame", async () => {
    const longFeed = "<rss><channel><item><title>" + "x".repeat(60) + "</title></item></channel></rss>";
    const module = await startModule(async () => longFeed);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    const first = renderer.textOps[renderer.textOps.length - 1].x;
    module.draw(renderer, area as any);
    const second = renderer.textOps[renderer.textOps.length - 1].x;
    expect(second).toBeLessThan(first);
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
