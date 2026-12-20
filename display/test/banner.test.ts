import { describe, expect, it } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import { VoiceBanner } from "../src/banner";
import { ModuleDispatcher } from "../src/dispatcher";

const font = { stringWidth: (text: string) => text.length * 5, height: () => 8 };
const area = { x: 2, y: 20, width: 188, height: 90 };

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
});
