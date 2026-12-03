import axios from "axios";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";
import { ImageToIcon, roundMinutes, assetPath } from "@uschi/shared";

const ICONS: Record<string, string> = {
  "0": "wsymbol_0001_sunny.png",
  "1": "wsymbol_0002_sunny_intervals.png",
  "2": "wsymbol_0003_white_cloud.png",
  "3": "wsymbol_0004_black_low_cloud.png",
  "45": "wsymbol_0006_mist.png",
  "48": "wsymbol_0007_fog.png",
  "51|53|55": "wsymbol_0017_cloudy_with_light_rain.png",
  "61|63|65": "wsymbol_0018_cloudy_with_heavy_rain.png",
  "66|67": "wsymbol_0021_cloudy_with_sleet.png",
  "71": "wsymbol_0019_cloudy_with_light_snow.png",
  "73|75": "wsymbol_0020_cloudy_with_heavy_snow.png",
  "80|81": "wsymbol_0017_cloudy_with_light_rain.png",
  "82": "wsymbol_0018_cloudy_with_heavy_rain.png",
  "85|86": "wsymbol_0021_cloudy_with_sleet.png",
  "95|96|99": "wsymbol_0024_thunderstorms.png",
};

export function weatherIconFor(code: number): string | undefined {
  return ICONS[String(code)] ?? ICONS[Object.keys(ICONS).find((k) => k.split("|").includes(String(code))) ?? ""];
}

type WeatherData = {
  current?: number;
  hourly: { time: string[]; temperature_2m: number[] };
  daily?: { weathercode?: number[] };
};

/**
 * Weather: open-meteo fetch (guarded - a failed fetch keeps the last
 * data, it can never kill the child) plus the header widget draw:
 * small icon + current temperature. Weather was header-only in the GUI
 * era and stays header-only here.
 */
export class WeatherWidget {
  private data: WeatherData | null = null;
  private iconPixels: Array<Array<{ r: number; g: number; b: number; a: number }>> = [];
  private iconCode = "";
  private updater: NodeJS.Timeout | null = null;
  private fetcher: () => Promise<WeatherData>;

  constructor(fetcher?: () => Promise<WeatherData>) {
    this.fetcher = fetcher ?? defaultWeatherFetch;
  }

  async start(): Promise<void> {
    await this.update();
    // idempotent: a second start() replaces the old interval
    if (this.updater) {
      clearInterval(this.updater);
    }
    this.updater = setInterval(() => void this.update(), 10 * 60 * 1000);
  }

  stop(): void {
    if (this.updater) {
      clearInterval(this.updater);
      this.updater = null;
    }
  }

  private async update(): Promise<void> {
    try {
      this.data = await this.fetcher();
      const slot = this.data.hourly.time.findIndex((item: string) => {
        const rounded = roundMinutes(new Date());
        const t = new Date(item);
        if (t < rounded) return false;
        if (t > rounded) return false;
        return true;
      });
      this.data.current = this.data.hourly.temperature_2m[slot];
      await this.loadIcon();
    } catch (error: any) {
      console.error("[Weather] update failed, keeping last data:", error?.message ?? error);
    }
  }

  private async loadIcon(): Promise<void> {
    const code = this.data?.daily?.weathercode?.[0];
    const icon = code === undefined ? undefined : weatherIconFor(code);
    if (!icon || this.iconCode === icon) {
      return;
    }
    const loader = new ImageToIcon({
      pathToImage: assetPath(`weather-icons/png/${icon}`),
      targetWidth: 10,
      targetHeight: 10,
    });
    this.iconPixels = await loader.getPixelArrayAsync();
    this.iconCode = icon;
  }

  draw(renderer: Renderer, x: number, y: number): void {
    if (this.data?.current !== undefined) {
      renderer.drawText(`${this.data.current} °C`, x + 13, y);
    } else {
      renderer.drawText("---", x + 13, y);
    }
    for (let line = 0; line < this.iconPixels.length; line++) {
      for (let row = 0; row < (this.iconPixels[line]?.length ?? 0); row++) {
        const pixel = this.iconPixels[line][row];
        if (pixel.a === 0) {
          continue;
        }
        renderer.fgColor((pixel.r << 16) | (pixel.g << 8) | pixel.b);
        renderer.setPixel(x + line, y + row);
      }
    }
  }
}

async function defaultWeatherFetch(): Promise<WeatherData> {
  const response = await axios.get(
    "https://api.open-meteo.com/v1/forecast?latitude=52.52&longitude=13.41&hourly=temperature_2m&daily=weathercode,temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=Europe%2FBerlin",
    { headers: { "Content-Type": "application/json" } }
  );
  return response.data as WeatherData;
}

/** Weather as a standalone module is intentionally thin: the widget IS the weather display. */
export class WeatherModule implements Module {
  readonly name = "weather";
  private widget: WeatherWidget;

  constructor(fetcher?: () => Promise<WeatherData>) {
    this.widget = new WeatherWidget(fetcher);
  }

  async start(): Promise<void> {
    await this.widget.start();
  }

  stop(): void {
    this.widget.stop();
  }

  draw(renderer: Renderer, area: DrawArea): void {
    renderer.drawText("Wetter", area.x + 60, area.y + 30);
    this.widget.draw(renderer, area.x + 60, area.y + 50);
  }
}
