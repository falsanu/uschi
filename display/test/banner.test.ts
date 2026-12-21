import { describe, expect, it } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import { VoiceBanner, METER_FRAME_MS } from "../src/banner";
import { ModuleDispatcher } from "../src/dispatcher";

const font = { stringWidth: (text: string) => text.length * 5, height: () => 8 };
const area = { x: 2, y: 20, width: 188, height: 90 };
/** the level bar's lowest row: bottom of the box minus the margin */
const barBottom = area.y + area.height - 1 - 2;

function countRow(renderer: MemoryRenderer, y: number, color: number): number {
  let count = 0;
  for (let x = area.x; x < area.x + area.width; x++) {
    if (renderer.pixel(x, y) === color) count++;
  }
  return count;
}

describe("VoiceBanner (#2)", () => {
  it("draws transcript and answer for the given seconds, then disappears", () => {
    let now = 1000;
    const banner = new VoiceBanner(font, () => now);
    banner.show({
      type: "banner",
      lines: [
        { text: "Uschi starte Wetter", color: 0x8fb8ff },
        { text: "Okay, ich starte Wetter.", color: 0xffffff },
      ],
      seconds: 5,
    });
    const renderer = new MemoryRenderer();
    banner.draw(renderer, area);
    expect(renderer.textOps.map((op) => op.text)).toEqual(["Uschi starte Wetter", "Okay, ich starte Wetter."]);
    // bottom-aligned box inside the content area
    expect(renderer.textOps[1].y).toBeLessThan(area.y + area.height);
    expect(renderer.textOps[0].y).toBeGreaterThan(area.y);

    now += 5001;
    const later = new MemoryRenderer();
    banner.draw(later, area);
    expect(later.textOps).toHaveLength(0);
  });

  it("wraps long answers and keeps the last lines when space runs out", () => {
    const banner = new VoiceBanner(font, () => 0);
    const long = Array.from({ length: 60 }, (_, i) => `wort${i}`).join(" ");
    banner.show({ type: "banner", lines: [{ text: long, color: 0xffffff }] });
    const renderer = new MemoryRenderer();
    banner.draw(renderer, { ...area, height: 40 });
    const texts = renderer.textOps.map((op) => op.text);
    expect(texts.length).toBe(4); // (40 - 4) / 9
    expect(texts[texts.length - 1]).toMatch(/wort59$/);
  });

  it("clears on an empty message and ignores garbage", () => {
    const banner = new VoiceBanner(font, () => 0);
    banner.show({ type: "banner", lines: [{ text: "x", color: 1 }] });
    expect(banner.visible()).toBe(true);
    banner.show({ type: "banner", lines: [] });
    expect(banner.visible()).toBe(false);
    banner.show({ type: "banner", lines: "nope" as any });
    expect(banner.visible()).toBe(false);
  });

  it("is routed by the dispatcher on every module and drawn over it", async () => {
    const shown: any[] = [];
    const drawn: string[] = [];
    const dispatcher = new ModuleDispatcher({
      registry: {
        hud: () => ({ name: "hud", start() {}, draw: () => void drawn.push("module") }),
      },
      contentPadding: {},
      frameMs: {},
      footerFor: () => undefined,
      errorFont: font,
      createFooter: () => {
        throw new Error("no footer");
      },
      createKidsService: () => {
        throw new Error("no kids");
      },
      createStatusService: () => {
        throw new Error("no status");
      },
      banner: {
        show: (message) => void shown.push(message),
        draw: () => void drawn.push("banner"),
      },
    });
    await dispatcher.activate("hud");
    dispatcher.handleMessage({ type: "banner", lines: [{ text: "hi", color: 1 }] });
    expect(shown).toHaveLength(1);
    dispatcher.drawFrame(new MemoryRenderer());
    expect(drawn).toEqual(["module", "banner"]);
  });

  it("draws a live level bar under 'Ich höre zu' and drops it without fresh levels", () => {
    let now = 0;
    const banner = new VoiceBanner(font, () => now);
    banner.show({ type: "banner", lines: [{ text: "Ich höre zu …", color: 1 }], seconds: 15, meter: true });
    expect(banner.preferredFrameMs()).toBe(METER_FRAME_MS);

    banner.setLevel({ type: "level", level: 0.75 });
    const loud = new MemoryRenderer();
    banner.draw(loud, area);
    // yellow above the speech threshold, 4 px high, 3/4 of the inner width
    // (one pixel of it is the grey threshold tick)
    const filled = Math.round(0.75 * (area.width - 4)) - 1;
    expect(countRow(loud, barBottom, 0xffc000)).toBe(filled);
    expect(countRow(loud, barBottom - 3, 0xffc000)).toBe(filled);
    expect(countRow(loud, barBottom - 4, 0xffc000)).toBe(0);

    now += 1000; // no update: the bar falls back to empty
    const stale = new MemoryRenderer();
    banner.draw(stale, area);
    expect(countRow(stale, barBottom, 0xffc000) + countRow(stale, barBottom, 0x00c020)).toBe(0);
    expect(countRow(stale, barBottom, 0x808080)).toBe(1); // the threshold tick stays

    banner.show({ type: "banner", lines: [] });
    expect(banner.preferredFrameMs()).toBeNull();
  });

  it("ignores levels for a banner without a bar", () => {
    const banner = new VoiceBanner(font, () => 0);
    banner.show({ type: "banner", lines: [{ text: "Okay", color: 1 }] });
    banner.setLevel({ type: "level", level: 1 });
    const renderer = new MemoryRenderer();
    banner.draw(renderer, area);
    for (let y = area.y; y < area.y + area.height; y++) {
      expect(countRow(renderer, y, 0xffc000)).toBe(0);
    }
    expect(banner.preferredFrameMs()).toBeNull();
  });

  it("routes levels to the banner and speeds the frame loop up while it animates", async () => {
    const levels: any[] = [];
    let animating = true;
    const dispatcher = new ModuleDispatcher({
      registry: { hud: () => ({ name: "hud", start() {}, draw() {} }) },
      contentPadding: {},
      frameMs: { hud: 1000 },
      footerFor: () => undefined,
      errorFont: font,
      createFooter: () => {
        throw new Error("no footer");
      },
      createKidsService: () => {
        throw new Error("no kids");
      },
      createStatusService: () => {
        throw new Error("no status");
      },
      banner: {
        show() {},
        draw() {},
        setLevel: (message) => void levels.push(message.level),
        preferredFrameMs: () => (animating ? 100 : null),
      },
    });
    await dispatcher.activate("hud");
    dispatcher.handleMessage({ type: "level", level: 0.4 });
    expect(levels).toEqual([0.4]);
    expect(dispatcher.frameMs()).toBe(100);
    animating = false;
    expect(dispatcher.frameMs()).toBe(1000);
  });
});
