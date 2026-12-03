import axios from "axios";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";
import { replaceUmlaute, getMinutes, drawTextLine } from "@uschi/shared";

type Departure = { line: string; dir: string; min: string };

/**
 * BVG: next tram departures for the configured stations.
 * Per-station fetches are guarded; the interval is cleared on stop.
 */
export class BvgModule implements Module {
  readonly name = "bvg";
  private stations: string[];
  private departures: Departure[] = [];
  private updater: NodeJS.Timeout | null = null;
  private font: FontInstance;
  private fetcher: (station: string) => Promise<Departure[]>;

  constructor(
    stations: string[],
    font: FontInstance,
    fetcher?: (station: string) => Promise<Departure[]>
  ) {
    this.stations = stations;
    this.font = font;
    this.fetcher = fetcher ?? defaultDeparturesFetch;
  }

  async start(): Promise<void> {
    if (!this.stations.length) {
      console.log("[BVG] no stations configured");
      return;
    }
    await this.update();
    // idempotent: a second start() replaces the old interval
    if (this.updater) {
      clearInterval(this.updater);
    }
    this.updater = setInterval(() => void this.update(), 30 * 1000);
  }

  stop(): void {
    if (this.updater) {
      clearInterval(this.updater);
      this.updater = null;
    }
  }

  private async update(): Promise<void> {
    const all: Departure[] = [];
    for (const station of this.stations) {
      try {
        all.push(...(await this.fetcher(station)));
      } catch (error: any) {
        console.error(`[BVG] update failed for ${station}:`, error?.message ?? error);
      }
    }
    this.departures = all;
  }

  draw(renderer: Renderer, area: DrawArea): void {
    renderer.font(this.font);
    renderer.fgColor(0xffffff);
    const sorted = [...this.departures]
      .sort((a, b) => parseInt(a.min) - parseInt(b.min))
      .slice(0, 7);
    sorted.forEach((item, i) => {
      drawTextLine(renderer, item.dir, area.x + 50, area.y + 3 + 10 * i, this.font, 100, false);
      renderer.drawText(item.line, area.x + 30, area.y + 3 + 10 * i);
      renderer.drawText(item.min, area.x + 10, area.y + 3 + 10 * i);
    });
  }
}

async function defaultDeparturesFetch(station: string): Promise<Departure[]> {
  const response = await axios.get(
    `https://v6.bvg.transport.rest/stops/${station}/departures?results=5`,
    { headers: { "Content-Type": "application/json" } }
  );
  return (response.data.departures ?? [])
    .filter((item: any) => item.line.product === "tram")
    .map((item: any) => ({
      line: item.line.name,
      dir: replaceUmlaute(item.destination.name),
      min: `${getMinutes(new Date(), new Date(item.plannedWhen))}'`,
    }));
}
