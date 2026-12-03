import axios from "axios";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";
import { ImageToIcon, assetPath } from "@uschi/shared";
import { weatherIconFor } from "./weather.js";

/** A pixel array as produced by ImageToIcon, drawable with setPixel. */
export type IconPixels = Array<Array<{ r: number; g: number; b: number; a: number }>>;

/** The daily slice of the open-meteo response the week module needs. */
export type DailyForecast = {
  daily: {
    time: string[];
    weathercode: number[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
  };
};

const ICON_SIZE = 20;
const UPDATE_INTERVAL_MS = 10 * 60 * 1000;

const WEEKDAY_ABBREVIATIONS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

/** German weekday abbreviation for an open-meteo ISO date (2026-12-01). */
export function weekdayAbbr(isoDate: string): string {
  const weekday = new Date(`${isoDate}T12:00:00Z`).getUTCDay();
  return WEEKDAY_ABBREVIATIONS[(weekday + 6) % 7] ?? "";
}

function formatTemp(value: number | undefined): string {
  return value === undefined ? "--°" : `${Math.round(value)}°`;
}

/**
 * Weather week (issue #21): the 7-day forecast as one compact frame -
 * seven columns, each with weekday abbreviation, weather icon and the
 * min/max temperature span in the small font. The fetch is guarded like
 * the weather module: a failed update keeps the last data and never
 * kills the display child (ADR-0001).
 */
export class WeatherWeekModule implements Module {
  readonly name = "weatherweek";
  private data: DailyForecast | null = null;
  private icons = new Map<string, IconPixels>();
  private updater: NodeJS.Timeout | null = null;
  private smallFont: FontInstance;
  private fetcher: () => Promise<DailyForecast>;
  private iconLoader: (icon: string) => Promise<IconPixels>;

  constructor(
    smallFont: FontInstance,
    fetcher?: () => Promise<DailyForecast>,
    iconLoader?: (icon: string) => Promise<IconPixels>
  ) {
    this.smallFont = smallFont;
    this.fetcher = fetcher ?? defaultWeeklyForecastFetch;
    this.iconLoader = iconLoader ?? defaultIconLoad;
  }

  async start(): Promise<void> {
    await this.refresh();
    // idempotent: a second start() replaces the old interval
    if (this.updater) {
      clearInterval(this.updater);
    }
    this.updater = setInterval(() => void this.refresh(), UPDATE_INTERVAL_MS);
  }

  stop(): void {
    if (this.updater) {
      clearInterval(this.updater);
      this.updater = null;
    }
  }

  /**
   * One guarded update cycle: fetch, load the missing icons, then swap
   * the data. Any failure keeps the previous state.
   */
  async refresh(): Promise<void> {
    try {
      const data = await this.fetcher();
      await this.loadMissingIcons(data);
      this.data = data;
    } catch (error: any) {
      console.error("[WeatherWeek] update failed, keeping last data:", error?.message ?? error);
    }
  }

  private async loadMissingIcons(data: DailyForecast): Promise<void> {
    for (const code of data.daily.weathercode) {
      const icon = weatherIconFor(code);
      if (!icon || this.icons.has(icon)) {
        continue;
      }
      try {
        this.icons.set(icon, await this.iconLoader(icon));
      } catch (error: any) {
        // an icon that will not load must not lose the whole forecast
        console.error(`[WeatherWeek] icon ${icon} failed:`, error?.message ?? error);
      }
    }
  }

  draw(renderer: Renderer, area: DrawArea): void {
    renderer.font(this.smallFont);
    const days = this.data?.daily;
    if (!days) {
      renderer.drawText("---", area.x, area.y);
      return;
    }
    const count = Math.min(7, days.time.length);
    const columnWidth = Math.floor(area.width / count);
    const abbrHeight = this.smallFont.height();
    // the week block (weekday, icon, max, min) is centered vertically
    // in the module's content area instead of hanging at its top
    const contentHeight = 3 * abbrHeight + ICON_SIZE + 5;
    const topOffset = Math.max(0, Math.floor((area.height - contentHeight) / 2));
    for (let i = 0; i < count; i++) {
      const columnX = area.x + i * columnWidth;
      const iconTop = area.y + topOffset + abbrHeight + 2;
      const tempsTop = iconTop + ICON_SIZE + 2;

      const abbr = weekdayAbbr(days.time[i]);
      this.drawCentered(renderer, abbr, columnX, columnWidth, area.y + topOffset);
      this.drawIcon(
        renderer,
        weatherIconFor(days.weathercode[i]),
        columnX + Math.floor((columnWidth - ICON_SIZE) / 2),
        iconTop
      );
      this.drawCentered(renderer, formatTemp(days.temperature_2m_max[i]), columnX, columnWidth, tempsTop);
      this.drawCentered(
        renderer,
        formatTemp(days.temperature_2m_min[i]),
        columnX,
        columnWidth,
        tempsTop + abbrHeight + 1
      );
    }
  }

  private drawCentered(renderer: Renderer, text: string, columnX: number, columnWidth: number, y: number): void {
    renderer.drawText(text, columnX + Math.floor((columnWidth - this.smallFont.stringWidth(text)) / 2), y);
  }

  private drawIcon(renderer: Renderer, icon: string | undefined, x: number, y: number): void {
    const pixels = icon ? this.icons.get(icon) : undefined;
    if (!pixels) {
      return;
    }
    for (let line = 0; line < pixels.length; line++) {
      for (let row = 0; row < (pixels[line]?.length ?? 0); row++) {
        const pixel = pixels[line][row];
        if (pixel.a === 0) {
          continue;
        }
        renderer.fgColor((pixel.r << 16) | (pixel.g << 8) | pixel.b);
        renderer.setPixel(x + line, y + row);
      }
    }
  }
}

async function defaultIconLoad(icon: string): Promise<IconPixels> {
  const loader = new ImageToIcon({
    pathToImage: assetPath(`weather-icons/png/${icon}`),
    targetWidth: ICON_SIZE,
    targetHeight: ICON_SIZE,
  });
  return loader.getPixelArrayAsync();
}

async function defaultWeeklyForecastFetch(): Promise<DailyForecast> {
  const lat = process.env.WEATHER_LAT ?? "52.52";
  const lon = process.env.WEATHER_LON ?? "13.41";
  const response = await axios.get(
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      `&daily=weathercode,temperature_2m_max,temperature_2m_min&forecast_days=7&timezone=Europe%2FBerlin`,
    { headers: { "Content-Type": "application/json" } }
  );
  return response.data as DailyForecast;
}
