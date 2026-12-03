import axios from "axios";
import { icsCalendarToObject, type VCalendar, type VEvent } from "ts-ics";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";
import { drawTextLine } from "@uschi/shared";

/**
 * Calendar: shows the next events from the published iCloud calendar.
 * Both fetches are guarded (a failed fetch keeps the last events) and
 * the update interval is cleared on stop - the old copies leaked one
 * interval per process.
 */
export class CalendarModule implements Module {
  readonly name = "calendar";
  private calendar: VCalendar | null = null;
  private events: VEvent[] = [];
  private updater: NodeJS.Timeout | null = null;
  private font: FontInstance;
  private calendarUrl: string;
  private fetcher: (url: string) => Promise<string>;

  constructor(
    calendarUrl: string,
    font: FontInstance,
    fetcher?: (url: string) => Promise<string>
  ) {
    this.calendarUrl = calendarUrl;
    this.font = font;
    this.fetcher = fetcher ?? defaultCalendarFetch;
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
      const body = await this.fetcher(this.calendarUrl);
      const c = icsCalendarToObject(body);
      c.events?.sort((a: VEvent, b: VEvent) => +new Date(a.start.date) - +new Date(b.start.date));
      this.calendar = c;
      this.events = this.pickNextEvents(4);
    } catch (error: any) {
      console.error("[Calendar] update failed, keeping last events:", error?.message ?? error);
    }
  }

  pickNextEvents(amount: number): VEvent[] {
    if (!this.calendar?.events) {
      return [];
    }
    const now = Date.now();
    let counter = 0;
    return this.calendar.events.filter((event: VEvent) => {
      if (counter < amount && event.start.date.getTime() > now) {
        counter++;
        return true;
      }
      return false;
    });
  }

  draw(renderer: Renderer, area: DrawArea): void {
    renderer.font(this.font);
    renderer.fgColor(0xffffff);
    this.events.forEach((e, i) => {
      const dateString = e.start.date.toLocaleString("de-DE") || "";
      renderer.fgColor(0xa36b4d);
      drawTextLine(renderer, dateString, area.x + 10, area.y + i * 22, this.font, 170, false);
      renderer.fgColor(0xffffff);
      drawTextLine(renderer, e.summary, area.x + 10, area.y + 10 + i * 22, this.font, 170, false);
    });
  }
}

async function defaultCalendarFetch(url: string): Promise<string> {
  const response = await axios.get(url);
  return response.data;
}
