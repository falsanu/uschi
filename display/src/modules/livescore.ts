import axios from "axios";
import { replaceUmlaute } from "@uschi/shared";
import { isFavorite } from "./soccerstandings.js";

/**
 * Livescore (issue #102): the shared live logic of the soccer matchday
 * pages and the `team` status footer source. Everything here is a pure
 * function of the match data and the clock, except the two small
 * stateful helpers at the end (GoalTracker, TeamLiveScore).
 *
 * OpenLigaDB carries no live minute and no explicit "running" flag, and
 * its live scores lag; espn.ts lays ESPN's live state over the matches
 * (ADR-0014). Without that overlay the state comes from the clock: a match is live inside its match
 * window - from kickoff until matchIsFinished, at most MATCH_WINDOW_MS
 * (a match whose finish flag never arrives must not stay live forever).
 */

export const MATCH_WINDOW_MS = 150 * 60 * 1000; // 2.5 h after kickoff
export const LIVE_POLL_MS = 60 * 1000; // inside a match window
export const IDLE_POLL_MS = 10 * 60 * 1000; // no match running
export const GOAL_HIGHLIGHT_MS = 2 * 60 * 1000; // „TOR!" / red row
export const FINAL_VISIBLE_MS = 30 * 60 * 1000; // „Endstand: …" in the footer
/** When the finish was not observed (started after the match), the end
 * is estimated as kickoff plus a typical match length incl. break. */
const ESTIMATED_MATCH_MS = 115 * 60 * 1000;

export type MatchResult = { pointsTeam1: number; pointsTeam2: number };
export type Goal = { scoreTeam1?: number | null; scoreTeam2?: number | null };
export type Team = { shortName: string; teamName: string };
export type MatchData = {
  matchID?: number;
  leagueName?: string;
  matchDateTime?: string; // local (Europe/Berlin), no zone
  matchDateTimeUTC?: string;
  matchIsFinished?: boolean;
  team1: Team;
  team2: Team;
  matchResults?: MatchResult[];
  goals: Goal[];
  /** ESPN's live state laid over the match (espn.ts, ADR-0014). */
  live?: LiveOverlay;
};

/** pre / in / post as ESPN reports it, the score and the match clock
 * („37'", „HT", „90'+3'"), only while in play. */
export type LiveOverlay = { state: "pre" | "in" | "post"; home: number; away: number; clock?: string };

export type MatchState = "scheduled" | "live" | "finished";

/** Kickoff as epoch ms, from the UTC field (the local one as fallback). */
export function kickoff(match: MatchData): number | undefined {
  const utc = match.matchDateTimeUTC;
  if (utc) {
    const time = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(utc) ? utc : `${utc}Z`);
    if (!Number.isNaN(time)) {
      return time;
    }
  }
  if (match.matchDateTime) {
    const time = Date.parse(match.matchDateTime);
    return Number.isNaN(time) ? undefined : time;
  }
  return undefined;
}

/** scheduled before kickoff, live inside the match window, finished after. */
export function matchState(match: MatchData, now: number): MatchState {
  if (match.matchIsFinished) {
    return "finished";
  }
  // the live source knows better than the clock (late kickoff, early end)
  if (match.live) {
    return match.live.state === "in" ? "live" : match.live.state === "post" ? "finished" : "scheduled";
  }
  const start = kickoff(match);
  if (start === undefined) {
    return "scheduled";
  }
  if (now < start) {
    return "scheduled";
  }
  return now < start + MATCH_WINDOW_MS ? "live" : "finished";
}

/**
 * When to poll next: every LIVE_POLL_MS while any match is live,
 * otherwise IDLE_POLL_MS - but never later than the next kickoff, so the
 * first goal does not wait up to ten minutes.
 */
export function nextPollMs(matches: MatchData[], now: number): number {
  let delay = IDLE_POLL_MS;
  for (const match of matches) {
    const state = matchState(match, now);
    if (state === "live") {
      return LIVE_POLL_MS;
    }
    const start = kickoff(match);
    if (state === "scheduled" && start !== undefined) {
      delay = Math.min(delay, Math.max(LIVE_POLL_MS, start - now));
    }
  }
  return delay;
}

/**
 * The score: the final result once OpenLigaDB has one (two results =
 * half time + end), else the last goal's running score, 0:0 for a live
 * match without goals, null before kickoff.
 */
export function score(match: MatchData, now: number): [number, number] | null {
  if (match.live && match.live.state !== "pre") {
    return [match.live.home, match.live.away];
  }
  const results = match.matchResults ?? [];
  const final = results[results.length - 1];
  if (results.length > 1 && final) {
    return [final.pointsTeam1, final.pointsTeam2];
  }
  for (let i = match.goals.length - 1; i >= 0; i--) {
    const goal = match.goals[i];
    if (typeof goal.scoreTeam1 === "number" && typeof goal.scoreTeam2 === "number") {
      return [goal.scoreTeam1, goal.scoreTeam2];
    }
  }
  return matchState(match, now) === "scheduled" ? null : [0, 0];
}

const WEEKDAYS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];

/** Kickoff as „Sa 15:30" in German local time (the local field is
 * already Europe/Berlin, so no time zone math on the Pi). */
export function formatKickoff(match: MatchData): string {
  const local = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(match.matchDateTime ?? "");
  if (!local) {
    return "";
  }
  const [, year, month, day, hour, minute] = local;
  const weekday = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day))).getUTCDay();
  return `${WEEKDAYS[weekday]} ${hour}:${minute}`;
}

export function teamName(team: Team): string {
  return replaceUmlaute((team.shortName || team.teamName).trim());
}

/** A match's identity across polls: the id, else kickoff + home team. */
function matchKey(match: MatchData): string {
  return match.matchID !== undefined
    ? String(match.matchID)
    : `${match.matchDateTimeUTC ?? match.matchDateTime}|${match.team1.teamName}`;
}

/**
 * Remembers each match's goal total across polls and when it last went
 * up. The first observation of a match only records it: a restart in
 * the middle of a match must not flash every old goal as new.
 */
export class GoalTracker {
  private totals = new Map<string, number>();
  private goalAt = new Map<string, number>();

  observe(matches: MatchData[], now: number): void {
    for (const match of matches) {
      const key = matchKey(match);
      const current = score(match, now);
      const total = current ? current[0] + current[1] : 0;
      const previous = this.totals.get(key);
      if (previous !== undefined && total > previous) {
        this.goalAt.set(key, now);
      }
      this.totals.set(key, total);
    }
  }

  /** Whether the match scored within the last GOAL_HIGHLIGHT_MS. */
  recentGoal(match: MatchData, now: number): boolean {
    const at = this.goalAt.get(matchKey(match));
    return at !== undefined && now >= at && now - at < GOAL_HIGHLIGHT_MS;
  }
}

/** Fetches the current matchday of one league (bl1 / bl2). */
export type MatchdayFetcher = (league: string) => Promise<MatchData[]>;

export const fetchMatchday: MatchdayFetcher = async (league) => {
  const res = await axios.get(`https://api.openligadb.de/getmatchdata/${league}/0/0`, { timeout: 15000 });
  return res.data;
};

/** The favorite's match of the current matchdays, if it has one. */
export function findTeamMatch(matches: MatchData[], favorite: string | undefined): MatchData | undefined {
  return matches.find((match) =>
    isFavorite(favorite, match.team1.teamName, match.team1.shortName, match.team2.teamName, match.team2.shortName)
  );
}

/**
 * The footer one-liner of a match: „St. Pauli 0:1 Hertha live", with
 * „TOR! " in front for GOAL_HIGHLIGHT_MS after a goal, the match clock
 * instead of „live" when ESPN has one („… Hertha 37'"), or „Endstand: …"
 * once finished. Null before kickoff (no preview, #102: Q6).
 */
export function teamLine(match: MatchData, now: number, recentGoal: boolean): string | null {
  const state = matchState(match, now);
  const current = score(match, now);
  if (state === "scheduled" || !current) {
    return null;
  }
  const pairing = `${teamName(match.team1)} ${current[0]}:${current[1]} ${teamName(match.team2)}`;
  if (state === "finished") {
    return `Endstand: ${pairing}`;
  }
  return `${recentGoal ? "TOR! " : ""}${pairing} ${match.live?.clock || "live"}`;
}

/**
 * The `team` status footer source (#102): the favorite's match in bl1
 * or bl2, polled with the live cadence while a match window is open.
 * Owns its own polling - a module only runs while its route is active
 * (ADR-0008). Guarded per league (ADR-0001): a failed poll keeps that
 * league's last data.
 */
export class TeamLiveScore {
  private favorite: string;
  private fetcher: MatchdayFetcher;
  private leagues: string[];
  private clock: () => number;
  private data = new Map<string, MatchData[]>();
  private goals = new GoalTracker();
  /** When a match was first seen finished, per match - the 30 min
   * „Endstand" window counts from there. */
  private finishedAt = new Map<string, number>();
  /** Matches seen live - only for those the finish time is observed;
   * otherwise the end is estimated from the kickoff. */
  private wasSeenLive = new Set<string>();
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    favorite: string,
    options: { fetcher?: MatchdayFetcher; leagues?: string[]; clock?: () => number } = {}
  ) {
    this.favorite = favorite;
    this.fetcher = options.fetcher ?? fetchMatchday;
    this.leagues = options.leagues ?? ["bl1", "bl2"];
    this.clock = options.clock ?? Date.now;
  }

  async start(): Promise<void> {
    // idempotent: the footer service starts again on every activation
    this.stop();
    this.running = true;
    await this.poll();
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /** The current footer line, or null when nothing is to be shown. */
  line(): string | null {
    const now = this.clock();
    const match = findTeamMatch(this.matches(), this.favorite);
    if (!match) {
      return null;
    }
    if (matchState(match, now) === "finished") {
      const key = matchKey(match);
      const start = kickoff(match);
      const end = this.finishedAt.get(key) ?? (start !== undefined ? start + ESTIMATED_MATCH_MS : undefined);
      if (end === undefined || now - end >= FINAL_VISIBLE_MS) {
        return null;
      }
    }
    return teamLine(match, now, this.goals.recentGoal(match, now));
  }

  /** One poll of every league, then the next one on the live cadence. */
  async poll(): Promise<void> {
    for (const league of this.leagues) {
      try {
        this.data.set(league, await this.fetcher(league));
      } catch (error: any) {
        console.error(`[Livescore] ${league} update failed, keeping last data:`, error?.message ?? error);
      }
    }
    const now = this.clock();
    const matches = this.matches();
    this.goals.observe(matches, now);
    const match = findTeamMatch(matches, this.favorite);
    if (match) {
      const key = matchKey(match);
      if (matchState(match, now) === "finished") {
        if (!this.finishedAt.has(key) && this.wasSeenLive.has(key)) {
          this.finishedAt.set(key, now);
        }
      } else if (matchState(match, now) === "live") {
        this.wasSeenLive.add(key);
      }
    }
    if (this.running) {
      if (this.timer) {
        clearTimeout(this.timer);
      }
      const watched = match ? [match] : [];
      this.timer = setTimeout(() => void this.poll(), nextPollMs(watched, now));
    }
  }

  private matches(): MatchData[] {
    return this.leagues.flatMap((league) => this.data.get(league) ?? []);
  }
}
