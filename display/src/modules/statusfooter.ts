import axios from "axios";
import { FluiddClient, formatDuration } from "./fluidd.js";
import { WashingClient, WashingSnapshot, programDisplayName } from "./washing.js";
import { UnifiClient, HealthEntry, unifiAlarm, unifiClientCount } from "./unifi.js";
import { HeadlinesSource } from "./footer.js";
import { parseRssTitles, sourceNameFromUrl } from "./newsticker.js";
import { TeamLiveScore } from "./livescore.js";

/**
 * Status footer service (issue #57): live status one-liners of the
 * fluidd printer, the Home Connect washing machine and the UniFi OS
 * console for the 10 px footer band - e.g. „Waschen: Baumwolle Rest
 * 42 min +++ Druckt: test.gcode 25 %". Owns lightweight read-only
 * clients of its own: a module only runs while its route is active
 * (ADR-0008), so the footer cannot borrow the modules' clients. On a
 * route where the washing module also runs, both hold a Home Connect
 * stream - two parallel event channels are within the API limit (10)
 * and cost no requests. When no source is active the band falls
 * through to the module's news feed, else it goes dark (the strip
 * stays reserved - no layout jump). The unifi line is deliberately
 * always visible when configured (#29: Q9), unlike the others. The
 * team line (#102) shows the favorite's live score only while its
 * match runs and for 30 min after.
 * Guarded like every fetcher (ADR-0001): a failed poll or a dropped
 * stream keeps the last data, it can never kill the display child.
 */

const POLL_MS = 15 * 1000; // the fluidd poll interval, like the module
const UNIFI_POLL_MS = 60 * 1000; // the unifi poll interval, like the module
const NEWS_FETCH_MS = 15 * 60 * 1000; // the fallback feed cadence
const FINISHED_VISIBLE_MS = 30 * 60 * 1000; // „Waschen: fertig" window, like the module
/** The dispatcher asks the service for the band on this cadence (#57):
 * the remaining-time countdown ticks live, not on the RSS cadence. */
export const STATUS_REFRESH_MS = 1000;

/** One status line source; both values come from the config env. */
export type StatusSource = "fluidd" | "washing" | "unifi" | "team";

/** The live status band the dispatcher asks for on its 1 s cadence. */
export type StatusBand = Promise<HeadlinesSource>;

export interface StatusFooterServiceOptions {
  /** Configured sources in band order (STATUS_FOOTER_<MODULE>). */
  sources: StatusSource[];
  /** The module's news feed as the idle fallthrough, if configured. */
  fallbackFeedUrl?: string;
  /** Injectable for tests; missing client + configured source = dark. */
  fluiddClient?: FluiddClient;
  washingClient?: WashingClient;
  unifiClient?: UnifiClient;
  /** The favorite team's live score (#102), polling on its own. */
  teamScore?: TeamLiveScore;
  rssFetcher?: (url: string) => Promise<string>;
}

export class StatusFooterService {
  private options: StatusFooterServiceOptions;
  /** The printer's last known state, kept on failures (ADR-0001). */
  private fluidd = {
    connected: false,
    state: "standby",
    filename: "",
    progress: 0,
    totalDuration: 0,
  };
  /** The washer's last merged snapshot (from listen + initial snapshot). */
  private washing: WashingSnapshot | null = null;
  /** The console's last health snapshot, kept on failures (ADR-0001). */
  private unifi = { connected: false, health: [] as HealthEntry[] };
  private remainingSeconds: number | undefined;
  private remainingAt = 0;
  private finishedAt: number | null = null;
  /** Cached fallback headlines with their source label. */
  private fallback: HeadlinesSource = { source: "", headlines: [] };
  private timers: NodeJS.Timeout[] = [];

  constructor(options: StatusFooterServiceOptions) {
    this.options = options;
  }

  async start(): Promise<void> {
    // idempotent: the dispatcher re-invokes start() on every route
    // activation (ADR-0008) - the timers must not stack
    for (const timer of this.timers) {
      clearInterval(timer);
    }
    this.timers = [];
    if (this.options.fluiddClient) {
      await this.pollFluidd();
      this.timers.push(setInterval(() => void this.pollFluidd(), POLL_MS));
    }
    if (this.options.washingClient) {
      this.options.washingClient.listen((state) => this.applyWashing(state));
      try {
        this.applyWashing(await this.options.washingClient.snapshot());
      } catch (error: any) {
        console.error(
          "[StatusFooter] initial washer snapshot failed, waiting for the stream:",
          error?.message ?? error
        );
      }
    }
    if (this.options.unifiClient) {
      await this.pollUnifi();
      this.timers.push(setInterval(() => void this.pollUnifi(), UNIFI_POLL_MS));
    }
    if (this.options.teamScore) {
      await this.options.teamScore.start();
    }
    if (this.options.fallbackFeedUrl) {
      await this.fetchFallback();
      this.timers.push(setInterval(() => void this.fetchFallback(), NEWS_FETCH_MS));
    }
  }

  stop(): void {
    for (const timer of this.timers) {
      clearInterval(timer);
    }
    this.timers = [];
    this.options.washingClient?.close();
    this.options.teamScore?.stop();
  }

  /**
   * The band content: the active sources' one-liners in configured
   * order, without a source label (the lines carry their own prefix);
   * the news fallthrough when nothing is active; empty when neither.
   */
  async band(): StatusBand {
    const lines = this.statusLines();
    if (lines.length) {
      return { source: "", headlines: lines };
    }
    if (this.fallback.headlines.length) {
      return this.fallback;
    }
    return { source: "", headlines: [] };
  }

  private statusLines(): string[] {
    const lines: string[] = [];
    for (const source of this.options.sources) {
      const line =
        source === "fluidd"
          ? this.fluiddLine()
          : source === "washing"
            ? this.washingLine()
            : source === "unifi"
              ? this.unifiLine()
              : source === "team"
                ? (this.options.teamScore?.line() ?? null)
                : null;
      if (line) {
        lines.push(line);
      }
    }
    return lines;
  }

  /** The printer one-liner; offline and idle states stay hidden (#57). */
  private fluiddLine(): string | null {
    if (!this.options.fluiddClient || !this.fluidd.connected) {
      return null;
    }
    switch (this.fluidd.state) {
      case "printing":
      case "paused":
        return `Druckt: ${this.fluidd.filename} ${Math.round(this.fluidd.progress * 100)} %`;
      case "complete":
        return `Fertig in ${formatDuration(this.fluidd.totalDuration)}`;
      default:
        return null;
    }
  }

  /** The washer one-liner; off/ready states stay hidden (#57). */
  private washingLine(): string | null {
    if (!this.options.washingClient) {
      return null;
    }
    const data = this.washing;
    if (!data || data.applianceOnline === false) {
      return null;
    }
    const program = data.programKey ? programDisplayName(data.programKey) : "Programm";
    const minutes = Math.max(0, Math.ceil((this.currentRemainingSeconds() ?? 0) / 60));
    switch (data.operationState) {
      case "Run":
      case "Pause":
        return `Waschen: ${program} Rest ${minutes} min`;
      case "DelayedStart":
        return `Waschen: ${program} Start in ${minutes} min`;
      case "Aborting":
        return "Waschen: bricht ab";
      case "ActionRequired":
        return "Waschen: Bitte nachsehen!";
      case "Error":
        return "Waschen: Fehler";
      case "Finished":
        return this.finishedAt !== null && Date.now() - this.finishedAt < FINISHED_VISIBLE_MS
          ? "Waschen: fertig"
          : null;
      default:
        return null;
    }
  }

  /**
   * The console one-liner - always visible when the source is
   * configured (#29: Q9, deliberately unlike fluidd/washing): the
   * family should see the network state even when everything is fine.
   */
  private unifiLine(): string | null {
    if (!this.options.unifiClient) {
      return null;
    }
    if (!this.unifi.connected) {
      return "Netz: offline";
    }
    const alarm = unifiAlarm(this.unifi.health);
    if (alarm) {
      return `Netz: ${alarm}`;
    }
    return `Netz: OK, ${unifiClientCount(this.unifi.health)} Clients`;
  }

  /** RemainingProgramTime plus the wall clock - counting down in Run
   * and DelayedStart, frozen otherwise (Auto-Counting, like the module). */
  private currentRemainingSeconds(): number | undefined {
    if (this.remainingSeconds === undefined) {
      return undefined;
    }
    const counting =
      this.washing?.operationState === "Run" || this.washing?.operationState === "DelayedStart";
    const elapsed = counting ? (Date.now() - this.remainingAt) / 1000 : 0;
    return Math.max(0, this.remainingSeconds - elapsed);
  }

  private applyWashing(state: WashingSnapshot): void {
    if (state.remainingSeconds !== undefined) {
      this.remainingSeconds = state.remainingSeconds;
      this.remainingAt = Date.now();
    }
    this.washing = state;
    if (state.operationState === "Finished") {
      if (this.finishedAt === null) {
        this.finishedAt = Date.now();
      }
    } else if (state.operationState !== undefined) {
      this.finishedAt = null;
    }
  }

  private async pollFluidd(): Promise<void> {
    if (!this.options.fluiddClient) {
      return;
    }
    try {
      await this.options.fluiddClient.serverInfo();
      this.fluidd.connected = true;
    } catch {
      this.fluidd.connected = false;
      return;
    }
    try {
      const status = await this.options.fluiddClient.queryStatus();
      const printStats = status.result?.status?.print_stats ?? {};
      if (typeof printStats.state === "string") {
        this.fluidd.state = printStats.state;
      }
      if (typeof printStats.filename === "string") {
        this.fluidd.filename = printStats.filename;
      }
      this.fluidd.progress = status.result?.status?.display_status?.progress ?? 0;
      this.fluidd.totalDuration = printStats.total_duration ?? 0;
    } catch (error: any) {
      console.error("[StatusFooter] printer poll failed, keeping last data:", error?.message ?? error);
    }
  }

  /** The console's health snapshot; offline on a failed poll, the
   * last data otherwise (ADR-0001). */
  private async pollUnifi(): Promise<void> {
    if (!this.options.unifiClient) {
      return;
    }
    try {
      this.unifi.health = await this.options.unifiClient.health();
      this.unifi.connected = true;
    } catch {
      this.unifi.connected = false;
    }
  }

  /** Cached news headlines for the idle fallthrough; guarded (ADR-0001). */
  private async fetchFallback(): Promise<void> {
    const url = this.options.fallbackFeedUrl;
    if (!url) {
      return;
    }
    const fetcher = this.options.rssFetcher ?? defaultRssFetch;
    try {
      const headlines = parseRssTitles(await fetcher(url));
      if (headlines.length) {
        this.fallback = { source: sourceNameFromUrl(url), headlines };
      }
    } catch (error: any) {
      console.error("[StatusFooter] fallback feed failed, keeping last headlines:", error?.message ?? error);
    }
  }
}

async function defaultRssFetch(rssUrl: string): Promise<string> {
  const response = await axios.get(rssUrl, { responseType: "text" });
  return response.data as string;
}
