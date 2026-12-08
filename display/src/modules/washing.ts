import axios from "axios";
import type { Readable } from "stream";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";

/**
 * Washing machine (issue #56): live status of the Siemens washer-dryer
 * on the LED matrix - program name, remaining time and a progress bar,
 * modeled on the fluidd module. Source is the Home Connect cloud API
 * (OAuth2 refresh-token flow like Spotify #30), but the data arrives
 * over a long-lived SSE event stream, NOT on a poll interval: the API
 * allows 1,000 requests/day per (client_id, user), a poll loop alone
 * would burn that budget, and the docs mandate the event channel
 * (ADR-0009). Read-only, scope WasherDryer-Monitor (the appliance is
 * a WasherDryer - a wrong scope yields 403 insufficient_scope). The remaining time counts down locally between events
 * (the docs' Auto-Counting), a snapshot is only fetched on (re)connect.
 * Guarded like every fetcher (ADR-0001 / #17): a dropped stream or an
 * offline appliance keeps the last data and reconnects with backoff, it
 * can never kill the display child. In a rotation the module only takes
 * a slot while a program is relevant (ADR-0006): running, finished
 * (30 min), or demanding attention.
 */

const API_BASE = "https://api.home-connect.com";
const LINE = 10; // line pitch for the 5x8 text font
const BAR_HEIGHT = 7;
const BAR_GAP = 2; // extra pixels between the progress bar and the line below
const SCROLL_MS = 1000; // one program character per second of wall clock
const ICON_SIZE = 28; // pixel-art washing machine, left of the text block
const ICON_GAP = 4; // pixels between icon and text
const TOKEN_MARGIN_MS = 60 * 1000; // renew the access token a minute early
const FINISHED_VISIBLE_MS = 30 * 60 * 1000; // "fertig" stays a rotation slot 30 min
/** SSE reconnect backoff, seconds; the last value repeats forever. */
const BACKOFF_SECONDS = [5, 15, 30, 60, 120, 300];
const IDLE_OFFLINE = "Waschmaschine • offline";
const IDLE_READY = "Waschmaschine • bereit";

/** One full picture of the washer, as the module consumes it. */
export interface WashingSnapshot {
  /** false when the last snapshot/stream attempt failed (Home Connect unreachable). */
  cloudOnline: boolean;
  /** false when the washer is off (the API's connected flag). */
  applianceOnline?: boolean;
  /** Short OperationState: Inactive, Ready, DelayedStart, Run, Pause, ActionRequired, Finished, Error, Aborting. */
  operationState?: string;
  /** Program key like LaundryCare.Washer.Program.Cotton. */
  programKey?: string;
  /** ProgramProgress, 0..100. */
  progressPercent?: number;
  /** RemainingProgramTime in seconds, at the moment of the event. */
  remainingSeconds?: number;
  /** Temperature in Celsius (option enum like GC30 -> 30). */
  temperatureC?: number;
  /** Spin speed in rpm (option enum like RPM1400 -> 1400). */
  spinRpm?: number;
  /** Current ProcessPhase short name: Washing, Rinsing, Spinning, Drying, ... */
  processPhase?: string;
}

/** The Home Connect endpoints the module needs; injectable for tests. */
export interface WashingClient {
  /** Full status/program snapshot; throws when the API is unreachable. */
  snapshot(): Promise<WashingSnapshot>;
  /**
   * Starts the event stream: onState fires for every state change with
   * the full merged picture. The client reconnects with backoff on its
   * own and re-snapshots after each reconnect - listen() never throws,
   * a dead stream is reported as cloudOnline: false, not as an error.
   */
  listen(onState: (state: WashingSnapshot) => void): void;
  close(): void;
}

/** OperationState short name: BSH.Common.EnumType.OperationState.Run -> Run. */
function operationShortName(value: unknown): string | undefined {
  return typeof value === "string" ? value.split(".").pop() : undefined;
}

/**
 * Temperature option value: either a plain number or the washer's enum
 * short name - LaundryCare.Washer.EnumType.Temperature.GC30 -> 30.
 */
function parseTemperature(value: unknown): number | undefined {
  if (typeof value === "number") {
    return value;
  }
  if (typeof value === "string") {
    const match = value.split(".").pop()?.match(/^GC(\d+)$/);
    if (match) {
      return Number(match[1]);
    }
  }
  return undefined;
}

/**
 * SpinSpeed option value: either a plain rpm number or the washer's
 * enum short name - LaundryCare.Washer.EnumType.SpinSpeed.RPM1400 -> 1400.
 */
function parseSpinSpeed(value: unknown): number | undefined {
  if (typeof value === "number") {
    return value;
  }
  if (typeof value === "string") {
    const match = value.split(".").pop()?.match(/^RPM(\d+)$/);
    if (match) {
      return Number(match[1]);
    }
  }
  return undefined;
}

/** German display names for the wash phases (ProcessPhase enum). */
const PHASE_NAMES: Record<string, string> = {
  Washing: "Waschen",
  Rinsing: "Spülen",
  Spinning: "Schleudern",
  Drying: "Trocknen",
  Refreshing: "Auffrischen",
};

/** German display names for the common washer programs (#56). */
const PROGRAM_NAMES: Record<string, string> = {
  Cotton: "Baumwolle",
  "Cotton.Eco4060": "Eco 40/60",
  Synthetic: "Pflegeleicht",
  Mix: "Mix",
  DelicatesSilk: "Fein/Seide",
  Wool: "Wolle",
  Sensitive: "Fein",
  Shirts: "Hemden",
  Spin: "Schleudern",
  SpinDrain: "Schleudern/Abpumpen",
  Rinse: "Spülen",
  Towels: "Handtücher",
  Outdoor: "Outdoor",
  DownDuvet: "Daunen",
  Sport: "Sport",
  DrumClean: "Trommelreinigen",
  Super15: "Super 15",
  Super30: "Super 30",
  TimeWash: "Zeitspar",
  Fluff: "Auflockern",
};

/** German program name, fallback: the key without its prefixes (#56). */
export function programDisplayName(programKey: string): string {
  const stripped = programKey
    .replace(/^LaundryCare\.Washer\.Program\./, "")
    .replace(/^LaundryCare\.Dryer\.Program\./, "")
    .replace(/^LaundryCare\./, "")
    .replace(/^BSH\.Common\.Root\./, "");
  return PROGRAM_NAMES[stripped] ?? stripped;
}

/** One event block of the SSE stream, already JSON-parsed. */
interface HcEvent {
  type?: string;
  data?: {
    items?: Array<{ key?: string; value?: unknown; unit?: string }>;
  };
}

/** A 401 renews the token once - a revoked token must not fail the
 * stream twice in a row; any other failure propagates to the caller. */
function is401(error: unknown): boolean {
  return (error as any)?.response?.status === 401;
}

export class HomeConnectApiClient implements WashingClient {
  private accessToken: string | null = null;
  private refreshTokenValue: string;
  private expiresAt = 0;
  /** The merged picture: events update single fields, snapshots replace it. */
  private merged: WashingSnapshot = { cloudOnline: false };
  private onState: ((state: WashingSnapshot) => void) | null = null;
  private running = false;
  private stream: Readable | null = null;
  private sleep: { reject: (reason?: Error) => void } | null = null;

  constructor(
    private clientId: string,
    private clientSecret: string,
    refreshToken: string,
    private haId: string
  ) {
    this.refreshTokenValue = refreshToken;
  }

  /** Refresh-token flow: fetch and cache the access token, renewed before expiry. */
  private async token(): Promise<string> {
    if (this.accessToken && Date.now() < this.expiresAt - TOKEN_MARGIN_MS) {
      return this.accessToken;
    }
    const response = await axios.post(
      `${API_BASE}/security/oauth/token`,
      new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: this.refreshTokenValue,
        client_id: this.clientId,
        client_secret: this.clientSecret,
      }),
      { headers: { "Content-Type": "application/x-www-form-urlencoded" } }
    );
    this.accessToken = response.data.access_token as string;
    this.expiresAt = Date.now() + (response.data.expires_in ?? 86400) * 1000;
    // some OAuth servers rotate the refresh token: a new one wins
    if (typeof response.data.refresh_token === "string") {
      this.refreshTokenValue = response.data.refresh_token;
    }
    return this.accessToken;
  }

  private async getJson(path: string, token?: string): Promise<any> {
    const response = await axios.get(`${API_BASE}${path}`, {
      headers: { Authorization: `Bearer ${token ?? (await this.token())}` },
      // 404 is data, not an error: no active program on the washer
      validateStatus: (status) => (status >= 200 && status < 300) || status === 404,
    });
    return response.status === 404 ? null : response.data;
  }

  private apply(patch: Partial<WashingSnapshot>): void {
    this.merged = { ...this.merged, ...patch };
    this.onState?.(this.merged);
  }

  /**
   * The authoritative full picture: the appliance list (connected flag),
   * the status endpoint (OperationState) and the active program. Only
   * called on (re)connect - the budget allows ~330 snapshots/day, the
   * event stream covers everything in between.
   */
  async snapshot(): Promise<WashingSnapshot> {
    const appliances = await this.getJson("/api/homeappliances");
    const appliance = appliances?.data?.homeappliances?.find(
      (entry: any) => entry.haId === this.haId
    );
    const state: WashingSnapshot = {
      cloudOnline: true,
      applianceOnline: !!appliance?.connected,
    };
    if (!state.applianceOnline) {
      return state;
    }
    const status = await this.getJson(`/api/homeappliances/${this.haId}/status`);
    for (const item of status?.data?.status ?? []) {
      if (item?.key === "BSH.Common.Status.OperationState") {
        const short = operationShortName(item.value);
        if (short) {
          state.operationState = short;
        }
      }
    }
    const program = await this.getJson(`/api/homeappliances/${this.haId}/programs/active`);
    if (program?.data?.key) {
      state.programKey = program.data.key as string;
    }
    for (const option of program?.data?.options ?? []) {
      this.readProgramOption(option, state);
    }
    return state;
  }

  /** Fills the program options into the snapshot (shared by stream items). */
  private readProgramOption(
    option: { key?: string; value?: unknown },
    state: Partial<WashingSnapshot>
  ): void {
    switch (option?.key) {
      case "BSH.Common.Option.ProgramProgress":
        state.progressPercent = Number(option.value);
        break;
      case "BSH.Common.Option.RemainingProgramTime":
        state.remainingSeconds = Number(option.value);
        break;
      case "LaundryCare.Washer.Option.Temperature": {
        const c = parseTemperature(option.value);
        if (c !== undefined) {
          state.temperatureC = c;
        }
        break;
      }
      case "LaundryCare.Washer.Option.SpinSpeed": {
        const rpm = parseSpinSpeed(option.value);
        if (rpm !== undefined) {
          state.spinRpm = rpm;
        }
        break;
      }
      case "LaundryCare.Common.Option.ProcessPhase": {
        const phase = operationShortName(option.value);
        if (phase) {
          state.processPhase = phase;
        }
        break;
      }
      default:
        break;
    }
  }

  listen(onState: (state: WashingSnapshot) => void): void {
    this.onState = onState;
    // idempotent: the dispatcher re-invokes start() on every route
    // activation (ADR-0008) - an already running stream must not spawn a
    // second streamLoop; only the listener swaps
    if (this.running) {
      return;
    }
    this.running = true;
    void this.streamLoop();
  }

  close(): void {
    this.running = false;
    this.stream?.destroy();
    this.stream = null;
    // wake the loop so a pending backoff sleep ends immediately
    this.sleep?.reject(new Error("closed"));
    this.sleep = null;
  }

  /**
   * Keeps one stream open. A failed open or a dropped connection sleeps
   * on the backoff ladder and retries forever - close() is the only exit
   * (ADR-0001: this can never kill the display child).
   */
  private async streamLoop(): Promise<void> {
    let attempt = 0;
    while (this.running) {
      let opened = false;
      // a 401 renews the token once per attempt; a token that keeps
      // failing must not retry in a tight loop (request storm)
      let renewed = false;
      try {
        const snapshot = await this.snapshot();
        this.apply(snapshot); // a snapshot replaces the merged picture
        await this.openStream();
        opened = true;
        attempt = 0; // the stream ran (again): backoff starts over
      } catch (error: any) {
        if (is401(error) && this.accessToken && !renewed) {
          this.accessToken = null;
          renewed = true;
          continue; // one immediate retry with a fresh token
        }
        console.error("[Washing] stream failed, reconnecting:", error?.message ?? error);
      } finally {
        if (!opened) {
          this.apply({ cloudOnline: false });
        }
      }
      if (!this.running) {
        return;
      }
      const waitMs = BACKOFF_SECONDS[Math.min(attempt, BACKOFF_SECONDS.length - 1)] * 1000;
      attempt++;
      try {
        await this.backoffSleep(waitMs);
      } catch {
        return; // close() woke us up
      }
    }
  }

  /** An interruptible sleep so close() does not wait out a backoff. */
  private backoffSleep(ms: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.sleep = null;
        resolve();
      }, ms);
      this.sleep = {
        reject: (reason) => {
          clearTimeout(timer);
          reject(reason);
        },
      };
    });
  }

  /** Opens the SSE channel; resolves when the server ends the stream. */
  private async openStream(): Promise<void> {
    const token = await this.token();
    const response = await axios.get(`${API_BASE}/api/homeappliances/${this.haId}/events`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "text/event-stream" },
      responseType: "stream",
    });
    this.apply({ cloudOnline: true });
    await new Promise<void>((resolve, reject) => {
      const stream = (this.stream = response.data as Readable);
      let buffer = "";
      stream.on("data", (chunk: Buffer) => {
        buffer += chunk.toString("utf8");
        // SSE blocks are separated by a blank line
        let separator = buffer.indexOf("\n\n");
        while (separator !== -1) {
          this.handleEventBlock(buffer.slice(0, separator));
          buffer = buffer.slice(separator + 2);
          separator = buffer.indexOf("\n\n");
        }
      });
      stream.on("end", () => resolve());
      stream.on("error", (error) => reject(error));
    });
    this.stream = null;
  }

  /** Parses one SSE block (event:/data: lines) and merges its items. */
  private handleEventBlock(block: string): void {
    let type = "";
    let data = "";
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) {
        type = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        data += line.slice(5).trim();
      }
      // lines starting with ":" are keep-alives, ignored
    }
    if (!type && !data) {
      return;
    }
    let event: HcEvent | null = null;
    try {
      event = data ? (JSON.parse(data) as HcEvent) : {};
    } catch {
      return; // a malformed block never takes the stream down
    }
    if (type === "CONNECTED" || event?.type === "CONNECTED") {
      this.apply({ cloudOnline: true, applianceOnline: true });
      return;
    }
    if (type === "DISCONNECTED" || event?.type === "DISCONNECTED") {
      this.apply({ applianceOnline: false });
      return;
    }
    for (const item of event?.data?.items ?? []) {
      this.applyItem(item);
    }
  }

  /** Merges one item (key/value pair) into the state. */
  private applyItem(item: { key?: string; value?: unknown }): void {
    const next: Partial<WashingSnapshot> = {};
    this.readProgramOption(item, next);
    switch (item?.key) {
      case "BSH.Common.Status.OperationState": {
        const short = operationShortName(item.value);
        if (short) {
          next.operationState = short;
        }
        break;
      }
      case "BSH.Common.Root.ActiveProgram":
        if (typeof item.value === "string") {
          next.programKey = item.value;
        }
        break;
      case "BSH.Common.Event.ProgramFinished":
        next.operationState = "Finished";
        next.progressPercent = 100;
        break;
      default:
        break;
    }
    if (Object.keys(next).length) {
      this.apply(next);
    }
  }
}

/** Wall-clock state of the scrolling program line. */
interface ScrollState {
  frame: number;
  lastAt: number | null;
}

export interface WashingFonts {
  textFont: FontInstance; // 5x8: status/program lines
  smallFont: FontInstance; // 4x6: the idle line
}

export class WashingModule implements Module {
  readonly name = "washing";
  private client: WashingClient;
  private fonts: WashingFonts;
  /** The last full picture from the client; null before the first update. */
  private data: WashingSnapshot | null = null;
  /** RemainingProgramTime at remainingAt - the countdown interpolates between events. */
  private remainingSeconds: number | undefined;
  private remainingAt = 0;
  /** Wall clock of the transition to Finished (ADR-0006: slot for 30 min). */
  private finishedAt: number | null = null;
  private scroll: ScrollState = { frame: 0, lastAt: null };

  constructor(client: WashingClient, fonts: WashingFonts) {
    this.client = client;
    this.fonts = fonts;
  }

  /** A relevant program is a rotation slot (ADR-0006): running, fresh
   * result or attention; an off machine never is. */
  active(): boolean {
    const data = this.data;
    if (!data || data.applianceOnline === false) {
      return false;
    }
    switch (data.operationState) {
      case "Run":
      case "Pause":
      case "DelayedStart":
      case "Aborting":
      case "ActionRequired":
      case "Error":
        return true;
      case "Finished":
        return this.finishedAt !== null && Date.now() - this.finishedAt < FINISHED_VISIBLE_MS;
      default:
        return false; // Inactive, Ready, unknown: nothing to show
    }
  }

  async start(): Promise<void> {
    this.client.listen((state) => this.apply(state));
    // the initial snapshot fills the panel at once; the stream covers
    // everything after. A failed start keeps listening - the stream
    // loop retries on its own (ADR-0001).
    try {
      this.apply(await this.client.snapshot());
    } catch (error: any) {
      console.error("[Washing] initial snapshot failed, waiting for the stream:", error?.message ?? error);
    }
  }

  stop(): void {
    this.client.close();
  }

  private apply(state: WashingSnapshot): void {
    if (state.remainingSeconds !== undefined) {
      this.remainingSeconds = state.remainingSeconds;
      this.remainingAt = Date.now();
    }
    this.data = state;
    if (state.operationState === "Finished") {
      if (this.finishedAt === null) {
        this.finishedAt = Date.now();
      }
    } else if (state.operationState !== undefined) {
      this.finishedAt = null;
    }
  }

  /**
   * RemainingProgramTime plus the wall clock since the last event -
   * only while the machine actually works (Auto-Counting: Run and
   * DelayedStart count down, Pause/ActionRequired freeze).
   */
  private currentRemainingSeconds(): number | undefined {
    if (this.remainingSeconds === undefined) {
      return undefined;
    }
    const counting =
      this.data?.operationState === "Run" || this.data?.operationState === "DelayedStart";
    const elapsed = counting ? (Date.now() - this.remainingAt) / 1000 : 0;
    return Math.max(0, this.remainingSeconds - elapsed);
  }

  private statusText(): string {
    if (this.data?.cloudOnline === false) {
      return "Home Connect offline";
    }
    switch (this.data?.operationState) {
      case "Run": {
        const phase = this.data.processPhase
          ? PHASE_NAMES[this.data.processPhase] ?? this.data.processPhase
          : null;
        return phase ? `Wäscht • ${phase}` : "Wäscht…";
      }
      case "Pause":
        return "Pausiert";
      case "DelayedStart":
        return "Start geplant";
      case "Aborting":
        return "Bricht ab…";
      case "ActionRequired":
        return "Bitte nachsehen!";
      case "Error":
        return "Fehler";
      case "Finished":
        return "Fertig";
      default:
        return "Status?";
    }
  }

  /** The program's options as one compact line: „30° • 1400 U/min". */
  private detailsText(): string {
    const parts: string[] = [];
    if (this.data?.temperatureC !== undefined) {
      parts.push(`${this.data.temperatureC}°`);
    }
    if (this.data?.spinRpm !== undefined) {
      parts.push(`${this.data.spinRpm} U/min`);
    }
    return parts.join(" • ");
  }

  draw(renderer: Renderer, area: DrawArea): void {
    const data = this.data;
    // machine off (or nothing heard yet): the dezent idle line, never a blank panel
    if (!data || data.applianceOnline === false) {
      this.drawIdle(renderer, area, IDLE_OFFLINE);
      return;
    }
    if (!data.operationState || data.operationState === "Inactive" || data.operationState === "Ready") {
      this.drawIdle(renderer, area, IDLE_READY);
      return;
    }
    renderer.font(this.fonts.textFont).fgColor(0xffffff);
    // vertically centered like fluidd: the whole block sits in the
    // middle of the content area instead of pinned to its top
    const showRemaining = this.currentRemainingSeconds() !== undefined;
    const details = this.detailsText();
    const showDetails = details !== "";
    const textHeight =
      LINE +
      LINE +
      (showDetails ? LINE : 0) +
      BAR_HEIGHT +
      (showRemaining ? BAR_GAP : 0) +
      (showRemaining ? LINE : 0);
    const contentHeight = Math.max(ICON_SIZE, textHeight);
    const offsetY = area.y + Math.max(0, Math.floor((area.height - contentHeight) / 2));

    this.drawIcon(renderer, area.x, offsetY + Math.floor(Math.max(0, (contentHeight - ICON_SIZE) / 2)));
    const indent = ICON_SIZE + ICON_GAP;
    const x = area.x + indent;
    const maxWidth = area.width - indent;
    let y = offsetY;

    renderer.drawText(this.statusText(), x, y);
    y += LINE;

    this.drawScrolling(
      renderer,
      data.programKey ? programDisplayName(data.programKey) : "Unbekanntes Programm",
      x,
      y,
      maxWidth
    );
    y += LINE;

    if (showDetails) {
      renderer.drawText(details, x, y);
      y += LINE;
    }

    this.drawProgressBar(renderer, x, y, maxWidth);
    y += BAR_HEIGHT;

    if (showRemaining) {
      renderer.drawText(this.remainingText(), x, y + BAR_GAP);
    }
  }

  /** „Rest 42 min" while washing, „Start in 42 min" while waiting for DelayedStart. */
  private remainingText(): string {
    const seconds = this.currentRemainingSeconds() ?? 0;
    const minutes = Math.max(0, Math.ceil(seconds / 60));
    return this.data?.operationState === "DelayedStart"
      ? `Start in ${minutes} min`
      : `Rest ${minutes} min`;
  }

  /** The dezent idle line, centered in small font - like Spotify's. */
  private drawIdle(renderer: Renderer, area: DrawArea, text: string): void {
    const font = this.fonts.smallFont;
    renderer.font(font).fgColor(0xffffff);
    const x = area.x + Math.max(0, Math.floor((area.width - font.stringWidth(text)) / 2));
    const y = area.y + Math.max(0, Math.floor((area.height - font.height()) / 2));
    renderer.drawText(text, x, y);
  }

  /** A small pixel-art washing machine: body, door drum, two knobs. */
  private drawIcon(renderer: Renderer, x: number, y: number): void {
    renderer
      .drawRect(x, y, ICON_SIZE, ICON_SIZE) // body
      .drawLine(x + 1, y + 5, x + ICON_SIZE - 2, y + 5) // panel separation
      .drawCircle(x + ICON_SIZE / 2, y + 16, 8) // door
      .drawCircle(x + ICON_SIZE / 2, y + 16, 5); // drum
    // the water inside the drum: a filled lower half circle
    for (let dx = -4; dx <= 4; dx++) {
      const dy = Math.floor(Math.sqrt(Math.max(0, 16 - dx * dx)));
      for (let offset = 0; offset <= Math.min(dy, 4); offset++) {
        renderer.setPixel(x + ICON_SIZE / 2 + dx, y + 16 + offset);
      }
    }
    renderer
      .setPixel(x + 20, y + 2) // knobs
      .setPixel(x + 24, y + 2)
      .setPixel(x + 3, y + 2) // display dot
      .setPixel(x + 5, y + 2);
  }

  /** Outline bar filled left to right, percent label on the right (fluidd look). */
  private drawProgressBar(renderer: Renderer, x: number, y: number, maxWidth: number): void {
    const percent = Math.min(100, Math.max(0, Math.round(this.data?.progressPercent ?? 0)));
    const label = `${percent} %`;
    const barWidth = Math.max(20, maxWidth - this.fonts.textFont.stringWidth(label) - 4);
    renderer.drawRect(x, y, barWidth, BAR_HEIGHT);
    const filled = Math.round((barWidth - 2) * (percent / 100));
    for (let px = 1; px <= filled; px++) {
      for (let py = 1; py < BAR_HEIGHT - 1; py++) {
        renderer.setPixel(x + px, y + py);
      }
    }
    renderer.drawText(label, x + barWidth + 4, y);
  }

  /** Static when it fits, a wall-clock ticker (one char per second) when not. */
  private drawScrolling(
    renderer: Renderer,
    text: string,
    x: number,
    y: number,
    maxWidth: number
  ): void {
    const font = this.fonts.textFont;
    if (font.stringWidth(text) <= maxWidth) {
      renderer.drawText(text, x, y);
      return;
    }
    const now = Date.now();
    if (this.scroll.lastAt === null) {
      this.scroll.lastAt = now;
    } else if (now - this.scroll.lastAt >= SCROLL_MS) {
      this.scroll.frame++;
      this.scroll.lastAt = now;
    }
    const pos = this.scroll.frame % (text.length + 8); // 8 blank chars as gap
    let visible = "";
    for (const ch of text.slice(pos)) {
      if (font.stringWidth(visible + ch) > maxWidth) {
        break;
      }
      visible += ch;
    }
    renderer.drawText(visible, x, y);
  }
}
