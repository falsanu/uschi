import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_KIDSNEWS_RSS_URL,
  KidsNewsService,
  KidsNewsItem,
  parseKidsNewsItems,
  parseTranslationReply,
  sanitizeForDisplay,
  selectRelevantItems,
} from "../src/modules/kidsnews";
import { MistralClient } from "../src/mistral";

/** A minimal Newsround-shaped RSS document around the given items. */
function feedXml(items: KidsNewsItem[]): string {
  const entries = items
    .map(
      (item) =>
        `<item><title><![CDATA[${item.title}]]></title>` +
        `<description><![CDATA[${item.description}]]></description>` +
        `<guid>${item.guid}</guid></item>`
    )
    .join("");
  return `<?xml version="1.0"?><rss><channel><title>BBC Newsround</title>${entries}</channel></rss>`;
}

function article(n: number, title = `Article number ${n} with a long enough title`): KidsNewsItem {
  return {
    guid: `https://www.bbc.co.uk/newsround/articles/cr1${n}#1`,
    title,
    description: `Description ${n} of the article.`,
  };
}

function video(n: number): KidsNewsItem {
  return {
    guid: `https://www.bbc.co.uk/newsround/videos/cgrr${n}#0`,
    title: `Video item number ${n}`,
    description: "A video description.",
  };
}

describe("parseKidsNewsItems", () => {
  it("extracts guid, title and description, CDATA stripped", () => {
    const items = parseKidsNewsItems(feedXml([article(1)]));
    expect(items).toEqual([
      {
        guid: "https://www.bbc.co.uk/newsround/articles/cr11#1",
        title: "Article number 1 with a long enough title",
        description: "Description 1 of the article.",
      },
    ]);
  });

  it("keeps items without a description but drops items without a title", () => {
    const xml = feedXml([
      { ...article(1), description: "" },
      { ...article(2), title: "" },
    ]);
    const items = parseKidsNewsItems(xml);
    expect(items.map((item) => item.guid)).toEqual([
      "https://www.bbc.co.uk/newsround/articles/cr11#1",
    ]);
  });
});

describe("selectRelevantItems", () => {
  it("keeps articles, drops videos, Watch Newsround and stubs", () => {
    const watch: KidsNewsItem = {
      guid: "https://www.bbc.co.uk/newsround/news/watch_newsround#0",
      title: "Watch Newsround",
      description: "The stream description.",
    };
    const shortTitle = { ...article(3), title: "Too short" };
    const noDescription = { ...article(4), description: "" };
    const relevant = selectRelevantItems([article(1), video(2), watch, shortTitle, noDescription]);
    expect(relevant.map((item) => item.guid)).toEqual([
      "https://www.bbc.co.uk/newsround/articles/cr11#1",
    ]);
  });
});

describe("sanitizeForDisplay", () => {
  it("maps typographic punctuation to the Latin-1 fonts' glyphs", () => {
    expect(sanitizeForDisplay("„Zitat“ und What's up – oder …")).toBe("Zitat und What's up - oder ...");
  });

  it("drops anything else beyond Latin-1 and keeps umlauts", () => {
    expect(sanitizeForDisplay("schöne Müllerin \u2713 ünbeliebt\u20AC")).toBe("schöne Müllerin  ünbeliebt");
  });
});

describe("parseTranslationReply", () => {
  it("parses a plain JSON array", () => {
    const entries = parseTranslationReply(
      '[{"title":"Sturm","teaser":"Übersetzter Teaser."}]',
      1
    );
    expect(entries).toEqual([{ title: "Sturm", teaser: "Übersetzter Teaser." }]);
  });

  it("parses a fenced reply with surrounding prose", () => {
    const entries = parseTranslationReply('```json\n[{"title":"A","teaser":"B"}]\n```', 1);
    expect(entries).toEqual([{ title: "A", teaser: "B" }]);
  });

  it("rejects a wrong entry count", () => {
    expect(() => parseTranslationReply('[{"title":"A","teaser":"B"}]', 2)).toThrow(/expected 2/);
  });

  it("rejects a reply without an array", () => {
    expect(() => parseTranslationReply("Leider kann ich nicht helfen.", 1)).toThrow(/no JSON array/);
  });
});

describe("MistralClient", () => {
  it("chats via the injected transport and returns the message content", async () => {
    const transport = vi.fn().mockResolvedValue({
      data: { choices: [{ message: { content: "Hallo" } }] },
    });
    const client = new MistralClient({ apiKey: "key", model: "mistral-small-latest", transport });
    const content = await client.chat({ system: "sys", user: "usr" });
    expect(content).toBe("Hallo");
    const [url, body, headers] = transport.mock.calls[0];
    expect(url).toContain("api.mistral.ai");
    expect(body.model).toBe("mistral-small-latest");
    expect(body.temperature).toBe(0);
    expect(headers.Authorization).toBe("Bearer key");
  });

  it("configured() reflects the key", () => {
    expect(new MistralClient({ apiKey: "key" }).configured()).toBe(true);
    const saved = process.env.MISTRAL_API_KEY;
    delete process.env.MISTRAL_API_KEY;
    try {
      expect(new MistralClient().configured()).toBe(false);
    } finally {
      if (saved !== undefined) {
        process.env.MISTRAL_API_KEY = saved;
      }
    }
  });
});

describe("KidsNewsService", () => {
  let cacheFile: string;

  beforeEach(() => {
    cacheFile = path.join(os.tmpdir(), `kidsnews-test-${Date.now()}-${Math.random()}.json`);
  });

  afterEach(() => {
    if (fs.existsSync(cacheFile)) {
      fs.unlinkSync(cacheFile);
    }
  });

  function makeService(
    xml: string,
    translate: ReturnType<typeof vi.fn> = vi.fn(async (items: KidsNewsItem[]) =>
      items.map((item) => ({ title: `DE: ${item.title}`, teaser: `DE: ${item.description}` }))
    )
  ) {
    const service = new KidsNewsService({
      rssUrl: DEFAULT_KIDSNEWS_RSS_URL,
      cacheFile,
      fetcher: async () => xml,
      translate,
    });
    return { service, translate };
  }

  it("translates new entries once, caches them, falls back to English", async () => {
    const xml = feedXml([article(1), video(2)]);
    const { service, translate } = makeService(xml);
    await service.start();
    service.stop();

    expect(translate).toHaveBeenCalledTimes(1);
    expect(translate).toHaveBeenCalledWith([article(1)]);
    expect(service.headlines()).toEqual([
      { title: `DE: ${article(1).title}`, teaser: `DE: ${article(1).description}` },
    ]);

    // a second poll must not translate the cached entry again
    await service.start();
    service.stop();
    expect(translate).toHaveBeenCalledTimes(1);
  });

  it("shows English originals when the translation fails and retries later", async () => {
    const failing = vi.fn().mockRejectedValue(new Error("api down"));
    const xml = feedXml([article(1)]);
    const service = new KidsNewsService({
      rssUrl: DEFAULT_KIDSNEWS_RSS_URL,
      cacheFile,
      fetcher: async () => xml,
      translate: failing,
    });
    await service.start();
    service.stop();

    expect(service.headlines()).toEqual([
      { title: article(1).title, teaser: article(1).description },
    ]);

    // once the API recovers, the entry gets translated
    const recovered = vi.fn(async (items: KidsNewsItem[]) =>
      items.map((item) => ({ title: `DE: ${item.title}`, teaser: `DE: ${item.description}` }))
    );
    const recoveredService = new KidsNewsService({
      rssUrl: DEFAULT_KIDSNEWS_RSS_URL,
      cacheFile,
      fetcher: async () => xml,
      translate: recovered,
    });
    await recoveredService.start();
    recoveredService.stop();
    expect(recoveredService.headlines()[0].title).toBe(`DE: ${article(1).title}`);
  });

  it("prunes cache entries that left the feed", async () => {
    const { service } = makeService(feedXml([article(1), article(2)]));
    await service.start();
    service.stop();

    const shrunk = new KidsNewsService({
      rssUrl: DEFAULT_KIDSNEWS_RSS_URL,
      cacheFile,
      fetcher: async () => feedXml([article(2)]),
      translate: async (items: KidsNewsItem[]) =>
        items.map((item) => ({ title: `DE: ${item.title}`, teaser: `DE: ${item.description}` })),
    });
    await shrunk.start();
    shrunk.stop();

    const cache = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
    expect(cache.map((entry: any) => entry.guid)).toEqual([article(2).guid]);
  });

  it("serves cached headlines after a restart without network", async () => {
    const { service } = makeService(feedXml([article(1)]));
    await service.start();
    service.stop();

    const offline = new KidsNewsService({
      rssUrl: DEFAULT_KIDSNEWS_RSS_URL,
      cacheFile,
      fetcher: async () => {
        throw new Error("network down");
      },
      translate: async () => {
        throw new Error("network down");
      },
    });
    await offline.start();
    offline.stop();

    expect(offline.headlines()).toEqual([
      { title: `DE: ${article(1).title}`, teaser: `DE: ${article(1).description}` },
    ]);
  });

  it("keeps the last headlines when the fetch fails", async () => {
    const xml = feedXml([article(1)]);
    const translate = vi.fn(async (items: KidsNewsItem[]) =>
      items.map((item) => ({ title: `DE: ${item.title}`, teaser: `DE: ${item.description}` }))
    );
    const service = new KidsNewsService({
      rssUrl: DEFAULT_KIDSNEWS_RSS_URL,
      cacheFile,
      fetcher: async () => xml,
      translate,
    });
    await service.start();
    service.stop();

    const broken = new KidsNewsService({
      rssUrl: DEFAULT_KIDSNEWS_RSS_URL,
      cacheFile,
      fetcher: async () => {
        throw new Error("network down");
      },
      translate,
    });
    await broken.start();
    broken.stop();

    expect(broken.headlines()).toEqual([{ title: `DE: ${article(1).title}`, teaser: `DE: ${article(1).description}` }]);
  });

  it("caps the headlines at the newest 15 entries", async () => {
    const items = Array.from({ length: 20 }, (_, i) => article(i + 1));
    const { service } = makeService(feedXml(items));
    await service.start();
    service.stop();

    const headlines = service.headlines();
    expect(headlines).toHaveLength(15);
    expect(headlines[0].title).toBe(`DE: ${items[0].title}`);
    expect(headlines[14].title).toBe(`DE: ${items[14].title}`);
  });
});
