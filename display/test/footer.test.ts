import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import { FooterTickerWidget } from "../src/modules/footer";
import { sourceNameFromUrl } from "../src/modules/newsticker";

const font = { stringWidth: (t: string) => t.length * 3, height: () => 6 };
const FOOTER_Y = 118; // renderer.height() - FOOTER_HEIGHT + 2, like index.ts

const FEED = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  "<rss version=\"2.0\"><channel>",
  "<item><title>Erste Schlagzeile</title></item>",
  "<item><title>Zweite Schlagzeile</title></item>",
  "<item><title>Dritte Schlagzeile</title></item>",
  "<item><title>Vierte Schlagzeile</title></item>",
  "</channel></rss>",
].join("\n");

const started: FooterTickerWidget[] = [];
async function startWidget(fetcher: (url: string) => Promise<string>): Promise<FooterTickerWidget> {
  const widget = new FooterTickerWidget(font, fetcher);
  await widget.start("https://www.tagesschau.de/xml/rss2/");
  started.push(widget);
  return widget;
}

afterEach(() => {
  while (started.length) {
    started.pop()?.stop();
  }
});

describe("FooterTickerWidget", () => {
  it("builds an endless band from the top 3 headlines, source-prefixed", async () => {
    const widget = await startWidget(async () => FEED);
    expect(widget.band()).toBe(
      "tagesschau: Erste Schlagzeile +++ tagesschau: Zweite Schlagzeile +++ tagesschau: Dritte Schlagzeile +++ "
    );
    expect(sourceNameFromUrl("https://newsfeed.kicker.de/news/bundesliga")).toBe("newsfeed");
  });

  it("draws the band scrolling left, wrapping seamlessly", async () => {
    const widget = await startWidget(async () => FEED);
    const renderer = new MemoryRenderer();
    widget.draw(renderer, 3, FOOTER_Y, 186);
    const first = renderer.textOps[0];
    // enters at the right edge (the offset advances before drawing)
    expect(first.x).toBe(3 + 186 - 2);
    widget.draw(renderer, 3, FOOTER_Y, 186);
    const second = renderer.textOps[1];
    // 2px per frame
    expect(second.x).toBe(first.x - 2);
  });

  it("wraps the offset after the full band passed", async () => {
    const widget = await startWidget(async () => FEED);
    const renderer = new MemoryRenderer();
    const cycle = font.stringWidth(widget.band()) + 186;
    for (let i = 0; i < cycle / 2 + 10; i++) {
      widget.draw(renderer, 3, FOOTER_Y, 186);
    }
    // still drawing inside/near the footer strip, never drifting off
    const last = renderer.textOps[renderer.textOps.length - 1];
    expect(last.x).toBeGreaterThan(3 - font.stringWidth(widget.band()));
    expect(last.x).toBeLessThanOrEqual(3 + 186);
  });

  it("keeps the last headlines when a fetch fails", async () => {
    let fail = false;
    const widget = await startWidget(async () => {
      if (fail) {
        throw new Error("offline");
      }
      return FEED;
    });
    fail = true;
    await widget.start("https://www.tagesschau.de/xml/rss2/"); // second poll
    expect(widget.band()).toContain("Erste Schlagzeile");
  });

  it("draws nothing while no headlines were ever loaded", async () => {
    const widget = await startWidget(async () => {
      throw new Error("feed down");
    });
    const renderer = new MemoryRenderer();
    widget.draw(renderer, 3, FOOTER_Y, 186);
    expect(renderer.textOps).toEqual([]);
  });

  it("goes dark when a provider returns no headlines (status idle, #57)", async () => {
    const widget = new FooterTickerWidget(font, async () => FEED);
    await widget.startWithProvider(async () => ({ source: "", headlines: ["Waschen: fertig"] }));
    expect(widget.band()).toContain("Waschen: fertig");
    // the wash is done and removed: an empty result is data, the band clears
    await widget.startWithProvider(async () => ({ source: "", headlines: [] }));
    expect(widget.band()).toBe(" +++ ");
    const renderer = new MemoryRenderer();
    widget.draw(renderer, 3, FOOTER_Y, 186);
    expect(renderer.textOps).toEqual([]);
    widget.stop();
  });

  it("drops the source prefix when the source label is empty (#57)", async () => {
    const widget = new FooterTickerWidget(font, async () => FEED);
    await widget.startWithProvider(async () => ({
      source: "",
      headlines: ["Waschen: Baumwolle Rest 42 min", "Druckt: test.gcode 25 %"],
    }));
    expect(widget.band()).toBe("Waschen: Baumwolle Rest 42 min +++ Druckt: test.gcode 25 % +++ ");
    widget.stop();
  });

  it("refreshes a provider on the given cadence, not the RSS default (#57)", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      let calls = 0;
      const widget = new FooterTickerWidget(font, async () => FEED);
      await widget.startWithProvider(async () => {
        calls++;
        return { source: "x", headlines: ["Zeile " + calls] };
      }, 1000);
      expect(calls).toBe(1); // the initial refresh, not an interval tick
      vi.advanceTimersByTime(15 * 60 * 1000 - 1); // the old RSS cadence
      expect(calls).toBe(15 * 60); // ticked every second instead
      widget.stop();
    } finally {
      vi.useRealTimers();
    }
  });
});
