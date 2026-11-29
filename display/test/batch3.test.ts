import { describe, expect, it } from "vitest";
import * as path from "path";
import { MemoryRenderer } from "@uschi/renderer";
import { SchimpfolinoModule, loadDictionary } from "../src/modules/schimpfolino";
import { ImageSliderModule, filterImageFiles } from "../src/modules/imageslider";
import { ScreensaverModule } from "../src/modules/screensaver";

const font = { stringWidth: (t: string) => t.length * 5, height: () => 12 };
const area = { x: 3, y: 27, width: 186, height: 82 };
const dictionaryPath = path.resolve(__dirname, "..", "data", "dictionary");

describe("SchimpfolinoModule", () => {
  it("loads the dictionary with all five word lists, special chars replaced", () => {
    const words = loadDictionary(dictionaryPath);
    for (const key of ["eeprom1", "eeprom2", "eeprom3", "eeprom4", "eeprom5"]) {
      expect(words[key].length).toBeGreaterThan(0);
    }
    const allWords = Object.values(words).flat();
    expect(allWords.some((word) => /[#%&*']/.test(word))).toBe(false);
  });

  it("generates a grammatical swear and draws both lines", () => {
    const module = new SchimpfolinoModule(dictionaryPath, font);
    const swear = module.currentSwear();
    expect(swear.first.length).toBeGreaterThan(1);
    expect(swear.second.length).toBeGreaterThan(1);

    const renderer = new MemoryRenderer();
    module.draw(renderer, area);
    const drawn = renderer.textOps.map((op) => op.text);
    expect(drawn).toEqual([swear.first, swear.second]);
    // second line starts below the first
    expect(renderer.textOps[1].y).toBeGreaterThan(renderer.textOps[0].y);
  });

  it("regenerates the swear every 5 draws", () => {
    const module = new SchimpfolinoModule(dictionaryPath, font);
    let regenerations = 0;
    const original = module.generateSwear.bind(module);
    (module as any).generateSwear = () => {
      regenerations++;
      return original();
    };
    const renderer = new MemoryRenderer();

    for (let i = 0; i < 5; i++) {
      module.draw(renderer, area);
    }
    expect(regenerations).toBe(0);

    module.draw(renderer, area); // 6th draw regenerates
    expect(regenerations).toBe(1);

    for (let i = 0; i < 5; i++) {
      module.draw(renderer, area);
    }
    expect(regenerations).toBe(2);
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

    // fade complete: full red, hold rate requested
    for (let i = 0; i < 13; i++) {
      module.draw(renderer, area);
    }
    expect(renderer.pixel(area.x, area.y)).toBe(0xff0000);
    expect(module.preferredFrameMs()).toBe(1000);

    // 4 more hold draws complete the 5-draw hold, then the next image
    // starts fading in from black
    for (let i = 0; i < 4; i++) {
      module.draw(renderer, area);
    }
    expect(module.preferredFrameMs()).toBe(20);
    module.draw(renderer, area);
    expect(renderer.pixel(area.x, area.y)).toBe(0x000000);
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
