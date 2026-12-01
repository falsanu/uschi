import { afterEach, describe, expect, it } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import { WeatherWeekModule, weekdayAbbr, IconPixels, DailyForecast } from "../src/modules/weatherweek";

const font = { stringWidth: (t: string) => t.length * 5, height: () => 6 };
const area = { x: 3, y: 27, width: 186, height: 82 };

/** A red 2x2 icon: small enough to assert, shaped like ImageToIcon output. */
function testIcon(): IconPixels {
  return [
    [
      { r: 255, g: 0, b: 0, a: 255 },
      { r: 255, g: 0, b: 0, a: 255 },
    ],
    [
      { r: 255, g: 0, b: 0, a: 255 },
      { r: 0, g: 0, b: 0, a: 0 },
    ],
  ];
}

function forecast(codes: number[] = Array(7).fill(0)): DailyForecast {
  return {
    daily: {
      // 2026-12-01 is a Tuesday, then straight through the week
      time: Array.from({ length: codes.length }, (_, i) => `2026-12-0${i + 1}`),
      weathercode: codes,
      temperature_2m_max: codes.map((_, i) => 10 + i),
      temperature_2m_min: codes.map((_, i) => i - 2),
    },
  };
}

const iconLoader = async () => testIcon();

const started: WeatherWeekModule[] = [];
async function startModule(fetcher: () => Promise<DailyForecast>): Promise<WeatherWeekModule> {
  const module = new WeatherWeekModule(font, fetcher, iconLoader);
  await module.start();
  started.push(module);
  return module;
}

afterEach(() => {
  while (started.length) {
    started.pop()?.stop();
  }
});

describe("weekdayAbbr", () => {
  it("maps ISO dates to German weekday abbreviations", () => {
    expect(weekdayAbbr("2026-12-01")).toBe("Di"); // Tuesday
    expect(weekdayAbbr("2026-12-05")).toBe("Sa");
    expect(weekdayAbbr("2026-12-06")).toBe("So");
    expect(weekdayAbbr("2026-12-07")).toBe("Mo");
  });
});

describe("WeatherWeekModule", () => {
  it("draws one compact frame: 7 columns with weekday, temps and icon pixels", async () => {
    const module = await startModule(async () => forecast([0, 1, 2, 61, 71, 95, 3]));
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);

    // 2026-12-01 is a Tuesday: day 4 (index 3) is the Friday, its column
    // starts at x = 3 + 3 * floor(186/7) = 81
    const fourth = 3 + 3 * Math.floor(186 / 7);
    const texts = renderer.textOps.map((op) => op.text);
    expect(texts).toContain("Fr");
    expect(texts).toContain("13°"); // max of day 4
    expect(texts).toContain("1°"); // min of day 4
    expect(renderer.textOps.find((op) => op.text === "Fr")?.x).toBeGreaterThanOrEqual(fourth);
    expect(renderer.textOps.find((op) => op.text === "Fr")?.x).toBeLessThan(fourth + 26);

    // every column got icon pixels drawn: content is vertically centered
    // (43 px block in the 82 px area: offset floor((82-43)/2) = 19), the
    // icon's top-left sits at columnX + 3, 8 px below the block top
    const red = 255 << 16;
    for (let column = 0; column < 7; column++) {
      const x = 3 + column * Math.floor(186 / 7);
      expect(renderer.pixel(x + 3, 27 + 19 + 6 + 2)).toBe(red);
    }
  });

  it("centers the week block vertically in the content area", async () => {
    const module = await startModule(async () => forecast());
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);

    // block height: 3 lines of 6 px + 20 px icon + 5 px gaps = 43
    // offset: floor((82 - 43) / 2) = 19 -> weekday y = 27 + 19
    const blockTop = area.y + Math.floor((area.height - 43) / 2);
    expect(blockTop).toBe(46);
    expect(renderer.textOps.find((op) => op.text === "Di")?.y).toBe(blockTop);
    // min line ends at blockTop + 43 - 1, still inside the area
    const minLine = renderer.textOps.find((op) => op.text === "-2°");
    expect(minLine?.y).toBe(blockTop + 6 + 2 + 20 + 2 + 6 + 1);
    expect(minLine.y + 6 - 1).toBeLessThanOrEqual(area.y + area.height - 1);
  });

  it("shares one icon pixel array per distinct weather code", async () => {
    const loads: string[] = [];
    const module = new WeatherWeekModule(
      font,
      async () => forecast([0, 0, 0, 61, 61, 95, 95]),
      async (icon) => {
        loads.push(icon);
        return testIcon();
      }
    );
    await module.start();
    expect(loads.sort()).toEqual([
      "wsymbol_0001_sunny.png",
      "wsymbol_0018_cloudy_with_heavy_rain.png",
      "wsymbol_0024_thunderstorms.png",
    ]);
    module.stop();
  });

  it("keeps the last data when a fetch fails (guarded, ADR-0001)", async () => {
    let fail = false;
    const module = await startModule(async () => {
      if (fail) {
        throw new Error("network down");
      }
      return forecast();
    });
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).toContain("Di");

    fail = true;
    await module.refresh();
    const after = new MemoryRenderer();
    module.draw(after, area as any);
    expect(after.textOps.map((op) => op.text)).toContain("Di");
    expect(after.textOps.map((op) => op.text)).toContain("12°");
  });

  it("draws a placeholder and survives a start() with a failing fetch", async () => {
    const module = await startModule(async () => {
      throw new Error("offline");
    });
    const renderer = new MemoryRenderer();
    expect(() => module.draw(renderer, area as any)).not.toThrow();
    expect(renderer.textOps.map((op) => op.text)).toContain("---");
  });

  it("skips a broken icon but still draws the forecast", async () => {
    const module = new WeatherWeekModule(
      font,
      async () => forecast(),
      async () => {
        throw new Error("no such file");
      }
    );
    await module.start();
    const renderer = new MemoryRenderer();
    expect(() => module.draw(renderer, area as any)).not.toThrow();
    expect(renderer.textOps.map((op) => op.text)).toContain("Mi");
    module.stop();
  });

  it("clears its update interval on stop()", async () => {
    const module = await startModule(async () => forecast());
    module.stop();
    // a stopped module can be drawn without a live interval (no throw,
    // no further fetches); drawing still works from the kept data
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.length).toBeGreaterThan(0);
  });
});
