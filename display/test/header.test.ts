import { describe, expect, it } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import { DisplayHeader } from "../src/header";
import { ModuleDispatcher } from "../src/dispatcher";

const font = { stringWidth: (text: string) => text.length * 5, height: () => 8 };

describe("the listening dot in the header (#2)", () => {
  function setup() {
    const header = new DisplayHeader({ titleFont: font, textFont: font });
    const dispatcher = new ModuleDispatcher({
      registry: {},
      contentPadding: {},
      frameMs: {},
      footerFor: () => undefined,
      errorFont: font,
      createFooter: () => {
        throw new Error("unused");
      },
      createKidsService: () => {
        throw new Error("unused");
      },
      createStatusService: () => {
        throw new Error("unused");
      },
      header,
    });
    const dot = () => {
      const renderer = new MemoryRenderer();
      header.draw(renderer, 1);
      return renderer.pixel(144, 9);
    };
    return { dispatcher, dot };
  }

  it("is green while the wake word is active, red otherwise, absent before the host spoke", () => {
    const { dispatcher, dot } = setup();
    expect(dot()).toBe(0);
    dispatcher.handleMessage({ type: "ears", listening: true });
    expect(dot()).toBe(0x00c020);
    dispatcher.handleMessage({ type: "ears", listening: false });
    expect(dot()).toBe(0xd00000);
  });
});
