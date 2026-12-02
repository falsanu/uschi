import { describe, expect, it, vi } from "vitest";
import * as path from "path";
import { MemoryRenderer } from "@uschi/renderer";
import { SchimpfolinoModule, loadDictionary } from "../src/modules/schimpfolino";
import { ImageSliderModule, filterImageFiles } from "../src/modules/imageslider";
import { ScreensaverModule } from "../src/modules/screensaver";

const font = { stringWidth: (t: string) => t.length * 5, height: () => 12 };
const area = { x: 3, y: 27, width: 186, height: 82 };
const dictionaryPath = path.resolve(import.meta.dirname, "..", "data", "dictionary");

describe("SchimpfolinoModule", () => {
  it("loads the dictionary with all five word lists, special chars replaced", () => {
    const words = loadDictionary(dictionaryPath);
    for (const key of ["eeprom1", "eeprom2", "eeprom3", "eeprom4", "eeprom5"]) {
      expect(words[key].length).toBeGreaterThan(0);
    }
    const allWords = Object.values(words).flat();
    expect(allWords.some((word) => /[#%&*']/.test(word))).toBe(false);
  });

  it("generates a grammatical swear, centered, in vivid colors", () => {
    const module = new SchimpfolinoModule(dictionaryPath, font);
    const swear = module.currentSwear();
    expect(swear.first.length).toBeGreaterThan(1);
    expect(swear.second.length).toBeGreaterThan(1);

    const renderer = new MemoryRenderer();
    // capture the fg color each line is drawn with (draw restores the old one)
    const drawnColors: number[] = [];
    const origText = renderer.drawText.bind(renderer);
    renderer.drawText = (text: string, x: number, y: number) => {
      drawnColors.push(renderer.readFgColor());
      return origText(text, x, y);
    };

    module.draw(renderer, area); // first fade-in frame: alpha 0, both lines black
    expect(module.preferredFrameMs()).toBe(20);
    expect(drawnColors.slice(-2)).toEqual([0x000000, 0x000000]);

    for (let i = 0; i < 24; i++) {
      module.draw(renderer, area); // run the fade-in
    }
    module.draw(renderer, area); // hold: full alpha
    const drawn = renderer.textOps.slice(-2).map((op) => op.text);
    expect(drawn).toEqual([swear.first, swear.second]);
    // both lines horizontally centered in the area
    for (const op of renderer.textOps.slice(-2)) {
      const expectedX = area.x + Math.max(0, Math.floor((area.width - font.stringWidth(op.text)) / 2));
      expect(op.x).toBe(expectedX);
    }
    // second line starts below the first
    expect(renderer.textOps[1].y).toBeGreaterThan(renderer.textOps[0].y);
    // vivid random colors: one channel fully on, one fully off - never gray
    const [firstColor, secondColor] = drawnColors.slice(-2);
    for (const color of [firstColor, secondColor]) {
      const channels = [color >> 16, (color >> 8) & 0xff, color & 0xff];
      expect(Math.max(...channels)).toBe(255);
      expect(Math.min(...channels)).toBe(0);
    }
  });

  it("regenerates the swear after hold and fade-out", () => {
    const module = new SchimpfolinoModule(dictionaryPath, font);
    let regenerations = 0;
    const original = module.generateSwear.bind(module);
    (module as any).generateSwear = () => {
      regenerations++;
      return original();
    };
    const renderer = new MemoryRenderer();

    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(0);
      for (let i = 0; i < 25; i++) {
        module.draw(renderer, area); // fade-in completes
      }
      module.draw(renderer, area); // first hold frame starts the hold clock
      expect(module.preferredFrameMs()).toBe(1000);
      expect(regenerations).toBe(0);

      for (let t = 1000; t < 5000; t += 1000) {
        vi.setSystemTime(t);
        module.draw(renderer, area);
      }
      expect(regenerations).toBe(0);

      vi.setSystemTime(5000);
      module.draw(renderer, area); // hold over: fade-out begins
      expect(module.preferredFrameMs()).toBe(20);
      expect(regenerations).toBe(0);

      for (let i = 0; i < 24; i++) {
        module.draw(renderer, area);
      }
      expect(regenerations).toBe(0);
      module.draw(renderer, area); // 25th fade-out frame: regenerate
      expect(regenerations).toBe(1);
      expect(module.preferredFrameMs()).toBe(20); // fading the new one in

      // the second cycle regenerates on the same rhythm
      vi.setSystemTime(9999);
      module.draw(renderer, area);
      expect(regenerations).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("ImageSliderModule", () => {
  it("filters only jpg/jpeg/png files", () => {
    expect(filterImageFiles(["a.jpg", "b.PNG", "c.jpeg", "d.txt", "e.gif", "f"])).toEqual([
      "a.jpg",
      "b.PNG",
      "c.jpeg",
    ]);
  });

  it("fades the image in from black, then holds and cycles", () => {
    const red = [[{ r: 255, g: 0, b: 0, a: 255 }]];
    const blue = [[{ r: 0, g: 0, b: 255, a: 255 }]];
    const module = new ImageSliderModule("/unused", font, [red, blue]);
    const renderer = new MemoryRenderer();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(0);
      // first fade frame: alpha 0 -> black; fast frame rate requested
      module.draw(renderer, area);
      expect(renderer.pixel(area.x, area.y)).toBe(0x000000);
      expect(module.preferredFrameMs()).toBe(20);

      // mid-fade: alpha 0.5 -> about half red
      for (let i = 0; i < 12; i++) {
        module.draw(renderer, area);
      }
      expect(module.preferredFrameMs()).toBe(20);
      const half = renderer.pixel(area.x, area.y);
      expect(half).toBeGreaterThan(0);
      expect(half).toBeLessThan(0xff0000);

      // fade complete: full red, hold rate requested, hold clock starts
      for (let i = 0; i < 13; i++) {
        module.draw(renderer, area);
      }
      expect(renderer.pixel(area.x, area.y)).toBe(0xff0000);
      expect(module.preferredFrameMs()).toBe(1000);

      // 5 s of wall clock hold, then the next image fades in from black
      vi.setSystemTime(4999);
      module.draw(renderer, area);
      expect(module.preferredFrameMs()).toBe(1000);
      vi.setSystemTime(5000);
      module.draw(renderer, area);
      expect(module.preferredFrameMs()).toBe(20);
      module.draw(renderer, area);
      expect(renderer.pixel(area.x, area.y)).toBe(0x000000);
    } finally {
      vi.useRealTimers();
    }
  });

  it("skips transparent pixels", () => {
    const image = [
      [
        { r: 255, g: 0, b: 0, a: 255 },
        { r: 255, g: 0, b: 0, a: 0 },
      ],
    ];
    const module = new ImageSliderModule("/unused", font, [image]);
    const renderer = new MemoryRenderer();
    for (let i = 0; i < 26; i++) {
      module.draw(renderer, area); // run through the fade
    }
    expect(renderer.pixel(area.x, area.y)).toBe(0xff0000);
    expect(renderer.pixel(area.x, area.y + 1)).toBe(0);
  });
});

describe("ScreensaverModule", () => {
  it("draws the dotted reset grid and moving bubbles", () => {
    const module = new ScreensaverModule(10);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area);
    // frame 0: the reset grid dot at the area origin is white
    expect(renderer.pixel(area.x, area.y)).toBe(0xffffff);

    for (let i = 0; i < 100; i++) {
      module.draw(renderer, area); // no clear between frames: trails accumulate
    }
    // 10 bubbles over 100 frames must light more than the grid dots alone
    expect(renderer.litPixelCount()).toBeGreaterThan(20);
  });
});
