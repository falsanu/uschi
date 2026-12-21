import axios from "axios";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";
import { replaceUmlaute } from "@uschi/shared";
import { CommuteTarget } from "../commute-file.js";

/** One section of a journey: a ride on a line, or a walk. */
export type CommuteLeg = {
  walking: boolean;
  /** Line name („M2“, „U2“, „255“), absent on walks. */
  line?: string;
  /** HAFAS product (tram, subway, suburban, bus, regional, ...). */
  product?: string;
  origin: string;
  destination: string;
  /** Real-time departure (falls back to the plan without a prognosis). */
  departure: Date;
  plannedDeparture: Date;
  arrival: Date;
  cancelled: boolean;
};

export type CommuteJourney = { legs: CommuteLeg[] };

export type CommuteFetcher = (departure: Date, target: CommuteTarget) => Promise<CommuteJourney[]>;

export type CommuteConfig = {
  /** Home as "lat,lon" (COMMUTE_FROM). */
  from: string;
  /** Default destination stop id of the free route (COMMUTE_TO), U Spittelmarkt. */
  to?: string;
  /** Minutes to get out of the door (COMMUTE_BUFFER_MIN), default 2, one for all. */
  bufferMin?: number;
};

/** Where the view goes and what it is called top right (person or place). */
export type CommuteDestination = { label: string; target: CommuteTarget };

/** Same destination? Compared by what the search is asked for. */
function targetKey(target: CommuteTarget): string {
  return `${target.type}:${target.id ?? ""}:${target.latitude ?? ""},${target.longitude ?? ""}`;
}

export type CommuteFonts = {
  titleFont: FontInstance; // spleen-8x16: „Los in 7 min“
  textFont: FontInstance; // 5x8: line names, alternatives
  smallFont: FontInstance; // 4x6: times and stops under the timeline
};

/** U Spittelmarkt (Berlin) in the VBB stop list. */
export const SPITTELMARKT = "900100013";
export const DEFAULT_BUFFER_MIN = 2;
const UPDATE_INTERVAL_MS = 60 * 1000;
/** A delay counts (yellow „+N“) from this many minutes on. */
const DELAY_THRESHOLD_MIN = 2;
const SHOWN_JOURNEYS = 3;

const WHITE = 0xffffff;
const GREY = 0x808080;
const WALK_GREY = 0x606060;
const YELLOW = 0xffd400;
const RED = 0xff2020;
const GREEN = 0x20d020;

/** BVG/VBB line colors: U-Bahn per line, otherwise per product. */
const UBAHN_COLORS: Record<string, number> = {
  U1: 0x7dad4c,
  U2: 0xda421e,
  U3: 0x16683d,
  U4: 0xf0d722,
  U5: 0x7e5330,
  U6: 0x8c6dab,
  U7: 0x528dba,
  U8: 0x224f86,
  U9: 0xf3791d,
};
const PRODUCT_COLORS: Record<string, number> = {
  suburban: 0x008d4f, // S-Bahn green
  tram: 0xbe1414, // tram red
  bus: 0x95276e, // bus purple
  regional: 0xe30613, // DB red
  express: 0xe30613,
  ferry: 0x0080ba,
};

export function lineColor(leg: Pick<CommuteLeg, "walking" | "line" | "product">): number {
  if (leg.walking) {
    return WALK_GREY;
  }
  if (leg.line && UBAHN_COLORS[leg.line]) {
    return UBAHN_COLORS[leg.line];
  }
  return PRODUCT_COLORS[leg.product ?? ""] ?? GREY;
}

/** Whole minutes from `from` to `to`, rounded down. */
function minutesBetween(from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / 60000);
}

export function journeyDeparture(journey: CommuteJourney): Date {
  return journey.legs[0].departure;
}

export function journeyArrival(journey: CommuteJourney): Date {
  return journey.legs[journey.legs.length - 1].arrival;
}

export function isCancelled(journey: CommuteJourney): boolean {
  return journey.legs.some((leg) => leg.cancelled);
}

/** Delay of a leg's departure in whole minutes (0 when on time or early). */
export function delayMinutes(leg: CommuteLeg): number {
  return Math.max(0, Math.round((leg.departure.getTime() - leg.plannedDeparture.getTime()) / 60000));
}

/** The rides of a journey, without the walks. */
export function rides(journey: CommuteJourney): CommuteLeg[] {
  return journey.legs.filter((leg) => !leg.walking);
}

/**
 * Minutes until I have to leave home: the journey starts at the door
 * (the first leg is the walk to the stop), minus the buffer for shoes
 * and jacket. 0 means „jetzt los“, negative means missed.
 */
export function leaveInMinutes(journey: CommuteJourney, now: Date, bufferMin: number): number {
  return minutesBetween(now, journeyDeparture(journey)) - bufferMin;
}

/**
 * The journeys worth showing: still reachable (leave in ≥ 0 min),
 * working ones before cancelled ones, each group by arrival, then by
 * departure. At most three - the best one plus two alternatives.
 */
export function selectJourneys(journeys: CommuteJourney[], now: Date, bufferMin: number): CommuteJourney[] {
  return journeys
    .filter((journey) => journey.legs.length > 0 && leaveInMinutes(journey, now, bufferMin) >= 0)
    .sort(
      (a, b) =>
        Number(isCancelled(a)) - Number(isCancelled(b)) ||
        journeyArrival(a).getTime() - journeyArrival(b).getTime() ||
        journeyDeparture(a).getTime() - journeyDeparture(b).getTime()
    )
    .slice(0, SHOWN_JOURNEYS);
}

/** HH:MM in Berlin time, whatever zone the Pi runs in. */
export function formatTime(date: Date): string {
  return date.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
}

/**
 * A stop name short enough for the panel: no „(Berlin)“, no
 * „[U2]“-style suffixes, no „Bhf“, umlauts replaced like the bvg module.
 */
export function shortStopName(name: string): string {
  return replaceUmlaute(
    name
      .replace(/\s*\(Berlin\)/g, "")
      .replace(/\s*\[[^\]]*\]/g, "")
      .replace(/\s+Bhf\b/g, "")
      .trim()
  );
}

/** Cut `text` until it fits `maxWidth` pixels (no ellipsis: 4 px matter). */
export function fitText(text: string, font: FontInstance, maxWidth: number): string {
  let fitted = text;
  while (fitted.length > 0 && font.stringWidth(fitted) > maxWidth) {
    fitted = fitted.slice(0, -1);
  }
  return fitted.trimEnd();
}

/** The HAFAS journeys response (v6.bvg.transport.rest) as CommuteJourneys. */
export function parseJourneys(data: any): CommuteJourney[] {
  return (data?.journeys ?? []).map((journey: any) => ({
    legs: (journey.legs ?? []).map((leg: any): CommuteLeg => {
      const plannedDeparture = new Date(leg.plannedDeparture ?? leg.departure);
      const plannedArrival = new Date(leg.plannedArrival ?? leg.arrival);
      return {
        walking: leg.walking === true,
        line: leg.line?.name,
        product: leg.line?.product,
        origin: leg.origin?.name ?? leg.origin?.address ?? "",
        destination: leg.destination?.name ?? leg.destination?.address ?? "",
        // a cancelled leg has no real-time departure, only the plan
        departure: leg.departure ? new Date(leg.departure) : plannedDeparture,
        plannedDeparture,
        arrival: leg.arrival ? new Date(leg.arrival) : plannedArrival,
        cancelled: leg.cancelled === true,
      };
    }),
  }));
}

/** The `to` query parameters of the HAFAS journey search for a target. */
export function targetParams(target: CommuteTarget): Record<string, string | number> {
  switch (target.type) {
    case "stop":
      return { to: target.id as string };
    case "poi":
      return {
        "to.id": target.id ?? "",
        "to.name": target.name,
        "to.latitude": target.latitude as number,
        "to.longitude": target.longitude as number,
      };
    default:
      return {
        "to.address": target.name,
        "to.latitude": target.latitude as number,
        "to.longitude": target.longitude as number,
      };
  }
}

function defaultFetcher(from: string): CommuteFetcher {
  const [latitude, longitude] = from.split(",").map((part) => part.trim());
  return async (departure: Date, target: CommuteTarget) => {
    const response = await axios.get("https://v6.bvg.transport.rest/journeys", {
      params: {
        "from.latitude": latitude,
        "from.longitude": longitude,
        "from.address": "Zuhause",
        ...targetParams(target),
        departure: departure.toISOString(),
        results: 4,
        stopovers: false,
        remarks: false,
      },
      timeout: 20000,
    });
    return parseJourneys(response.data);
  };
}

/**
 * Commute (#110): the ride from home to a destination - a family
 * member's (`commute/<person>`) or the free one chosen on demand
 * (`commute`, U Spittelmarkt until something is chosen). Top: „Los in
 * X min“ (from the door, walk included, minus the buffer), top right
 * the person or place and the arrival; middle: the best journey as a timeline, one bar per ride in
 * its line color, walks as a grey dotted line, departure and stop under
 * each ride; bottom: two alternatives. Real-time times, delays in
 * yellow „+N“, a cancelled journey red and struck through at the end.
 * Polls every minute while running; fetches are guarded (ADR-0001).
 */
export class CommuteModule implements Module {
  readonly name = "commute";
  private journeys: CommuteJourney[] = [];
  private loaded = false;
  private label = "";
  private currentKey: string | null = null;
  /** an update was skipped while the slot was hidden */
  private skipped = false;
  private updater: NodeJS.Timeout | null = null;
  private readonly bufferMin: number;
  private readonly fetcher: CommuteFetcher;
  private readonly clock: () => Date;

  constructor(
    config: CommuteConfig,
    private readonly fonts: CommuteFonts,
    /** Re-read on every update: a destination changed in the web UI applies without respawn. */
    private readonly destination: () => CommuteDestination | null,
    fetcher?: CommuteFetcher,
    clock: () => Date = () => new Date(),
    /** Rotation slot gate (ADR-0006), re-checked each time: the hudschool slots follow the „im School-HUD“ flag without respawn. */
    private readonly activeWhen?: () => boolean
  ) {
    this.bufferMin = config.bufferMin ?? DEFAULT_BUFFER_MIN;
    this.fetcher = fetcher ?? defaultFetcher(config.from);
    this.clock = clock;
  }

  async start(): Promise<void> {
    await this.update();
    // idempotent: a second start() replaces the old interval
    if (this.updater) {
      clearInterval(this.updater);
    }
    this.updater = setInterval(() => void this.update(), UPDATE_INTERVAL_MS);
  }

  stop(): void {
    if (this.updater) {
      clearInterval(this.updater);
      this.updater = null;
    }
  }

  /** Whether the rotation shows this slot; always for a route of its own. */
  active(): boolean {
    const on = this.activeWhen ? this.activeWhen() : true;
    if (on && this.skipped) {
      // just switched on: fetch now instead of at the next minute
      this.skipped = false;
      void this.update();
    }
    return on;
  }

  /** One guarded update: a failure keeps the last journeys. */
  async update(): Promise<void> {
    if (this.activeWhen && !this.activeWhen()) {
      this.skipped = true;
      return; // a hidden school slot does not poll the BVG
    }
    const now = this.clock();
    const destination = this.destination();
    if (!destination) {
      this.journeys = [];
      this.label = "";
      this.currentKey = null;
      this.loaded = true;
      return;
    }
    this.label = destination.label;
    const key = targetKey(destination.target);
    if (key !== this.currentKey) {
      // a new destination never shows the old one's journeys
      this.journeys = [];
      this.loaded = false;
      this.currentKey = key;
    }
    try {
      // ask from the earliest door time I can still make
      this.journeys = await this.fetcher(new Date(now.getTime() + this.bufferMin * 60000), destination.target);
      this.loaded = true;
    } catch (error: any) {
      console.error("[Commute] update failed:", error?.message ?? error);
    }
  }

  /** The journeys as they are drawn right now. */
  shown(): CommuteJourney[] {
    return selectJourneys(this.journeys, this.clock(), this.bufferMin);
  }

  draw(renderer: Renderer, area: DrawArea): void {
    const now = this.clock();
    const journeys = this.shown();
    const { titleFont, textFont } = this.fonts;
    if (!journeys.length) {
      renderer.font(textFont).fgColor(GREY);
      const hint = !this.currentKey
        ? "Kein Ziel eingetragen"
        : this.loaded
          ? "Keine Verbindung gefunden"
          : "Lade Verbindungen ...";
      renderer.drawText(hint, area.x + 2, area.y + 2);
      if (this.label) {
        renderer.fgColor(WHITE);
        renderer.drawText(fitText(this.label, textFont, area.width - 4), area.x + 2, area.y + 12);
      }
      return;
    }
    const [best, ...alternatives] = journeys;

    // „Los in X min“, colored by urgency, arrival on the right
    const leave = leaveInMinutes(best, now, this.bufferMin);
    renderer.font(titleFont).fgColor(isCancelled(best) ? RED : leave <= 1 ? RED : leave <= 4 ? YELLOW : GREEN);
    const title = leave <= 0 ? "Jetzt los!" : `Los in ${leave} min`;
    renderer.drawText(title, area.x + 1, area.y);
    // top right, two lines: whose ride (or which place), then the arrival
    const right = area.x + area.width - 1;
    const labelWidth = right - (area.x + 1 + titleFont.stringWidth(title) + 6);
    const label = fitText(shortStopName(this.label), textFont, labelWidth);
    renderer.font(textFont).fgColor(WHITE);
    if (label) {
      renderer.drawText(label, right - textFont.stringWidth(label), area.y);
    }
    const arrival = `an ${formatTime(journeyArrival(best))}`;
    renderer.fgColor(GREY);
    renderer.drawText(arrival, right - textFont.stringWidth(arrival), area.y + 9);

    this.drawTimeline(renderer, best, { x: area.x + 1, y: area.y + 19, width: area.width - 2, height: 24 });

    alternatives.forEach((journey, i) => {
      this.drawAlternative(renderer, journey, now, area.x + 1, area.y + 47 + 10 * i, area.width - 2);
    });
  }

  /** The best journey: proportional bars from door to Spittelmarkt. */
  private drawTimeline(renderer: Renderer, journey: CommuteJourney, box: DrawArea): void {
    const { textFont, smallFont } = this.fonts;
    const start = journeyDeparture(journey).getTime();
    const span = Math.max(1, journeyArrival(journey).getTime() - start);
    const xAt = (date: Date) => box.x + Math.round(((date.getTime() - start) / span) * (box.width - 1));
    const barHeight = 9;

    for (const leg of journey.legs) {
      const x0 = xAt(leg.departure);
      const x1 = Math.max(x0, xAt(leg.arrival) - 1); // 1 px gap between bars
      renderer.fgColor(lineColor(leg));
      if (leg.walking) {
        // dotted line through the middle of the bar row
        for (let x = x0; x <= x1; x += 2) {
          renderer.setPixel(x, box.y + Math.floor(barHeight / 2));
        }
        continue;
      }
      for (let y = box.y; y < box.y + barHeight; y++) {
        renderer.drawLine(x0, y, x1, y);
      }
      const name = leg.line ?? "";
      const width = x1 - x0 + 1;
      if (name && textFont.stringWidth(name) <= width - 2) {
        renderer.font(textFont).fgColor(leg.line === "U4" ? 0x000000 : WHITE);
        renderer.drawText(name, x0 + Math.floor((width - textFont.stringWidth(name)) / 2), box.y + 1);
      }
      if (leg.cancelled) {
        renderer.fgColor(RED);
        renderer.drawLine(x0, box.y + barHeight - 1, x1, box.y);
      }
    }

    // under each ride: departure (yellow +N when late) and boarding stop,
    // cut where the next ride's label starts
    const rideLegs = rides(journey);
    renderer.font(smallFont);
    rideLegs.forEach((leg, i) => {
      const x = xAt(leg.departure);
      const next = rideLegs[i + 1];
      const maxWidth = (next ? xAt(next.departure) : box.x + box.width) - x - 2;
      const delay = delayMinutes(leg);
      const late = delay >= DELAY_THRESHOLD_MIN;
      const time = late ? `${formatTime(leg.departure)}+${delay}` : formatTime(leg.departure);
      renderer.fgColor(leg.cancelled ? RED : late ? YELLOW : WHITE);
      renderer.drawText(fitText(time, smallFont, Math.max(maxWidth, smallFont.stringWidth(time))), x, box.y + barHeight + 2);
      renderer.fgColor(GREY);
      renderer.drawText(fitText(shortStopName(leg.origin), smallFont, maxWidth), x, box.y + barHeight + 9);
    });
  }

  /** One compact line: „7:52 M2 U2 an 8:21 +3“, cancelled red and struck through. */
  private drawAlternative(renderer: Renderer, journey: CommuteJourney, now: Date, x: number, y: number, width: number): void {
    const { textFont } = this.fonts;
    const first = rides(journey)[0];
    const delay = first ? delayMinutes(first) : 0;
    const cancelled = isCancelled(journey);
    const leave = leaveInMinutes(journey, now, this.bufferMin);
    const lines = rides(journey)
      .map((leg) => leg.line ?? "")
      .filter(Boolean)
      .join(" ");
    renderer.font(textFont);

    let cursor = x;
    const put = (text: string, color: number, gap = 5) => {
      renderer.fgColor(color);
      renderer.drawText(text, cursor, y);
      cursor += textFont.stringWidth(text) + gap;
    };
    put(formatTime(journeyDeparture(journey)), cancelled ? RED : WHITE);
    if (!cancelled && delay >= DELAY_THRESHOLD_MIN) {
      put(`+${delay}`, YELLOW);
    }
    const arrival = `an ${formatTime(journeyArrival(journey))}`;
    const leaveText = `${leave}'`;
    const right = x + width - textFont.stringWidth(arrival);
    put(fitText(lines, textFont, right - cursor - textFont.stringWidth(leaveText) - 10), cancelled ? RED : WHITE);
    renderer.fgColor(cancelled ? RED : GREY);
    renderer.drawText(leaveText, right - textFont.stringWidth(leaveText) - 5, y);
    renderer.fgColor(cancelled ? RED : WHITE);
    renderer.drawText(arrival, right, y);
    if (cancelled) {
      renderer.fgColor(RED);
      const strikeY = y + Math.floor(textFont.height() / 2);
      renderer.drawLine(x, strikeY, x + width - 1, strikeY);
    }
  }
}

/** COMMUTE_* from the environment; null when COMMUTE_FROM is missing or malformed. */
export function commuteConfigFromEnv(env: NodeJS.ProcessEnv): CommuteConfig | null {
  const from = env.COMMUTE_FROM?.trim();
  if (!from || !/^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(from)) {
    return null;
  }
  const buffer = Number(env.COMMUTE_BUFFER_MIN);
  return {
    from,
    to: env.COMMUTE_TO?.trim() || SPITTELMARKT,
    bufferMin: env.COMMUTE_BUFFER_MIN !== undefined && Number.isFinite(buffer) && buffer >= 0 ? buffer : DEFAULT_BUFFER_MIN,
  };
}
