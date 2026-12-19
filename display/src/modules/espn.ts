import axios from "axios";
import { MatchData, MatchdayFetcher, fetchMatchday, kickoff } from "./livescore.js";

/**
 * ESPN live overlay (issue #102, ADR-0014): OpenLigaDB stays the
 * matchday (German names, kickoffs, final results), but its live scores
 * lag - on 2026-12-19 a running bl2 match stood at 0:0 there while it
 * was 1:0 for half an hour. ESPN's public scoreboard (no key,
 * undocumented) is live to the minute, so for every match that runs or
 * ended without a final result at OpenLigaDB, the ESPN score, state and
 * clock are laid over it.
 *
 * The scoreboard takes one date per request (a range is refused), so
 * only the days with such a match are fetched. ESPN names are English
 * („Bayern Munich"): a match is paired by kickoff plus a shared name
 * word, falling back to the only unpaired one at that kickoff.
 * Guarded (ADR-0001): a failed ESPN call leaves the OpenLigaDB data.
 */

export const ESPN_LEAGUES: Record<string, string> = { bl1: "ger.1", bl2: "ger.2" };

/** The parts of an ESPN scoreboard event the overlay reads. */
export interface EspnEvent {
  date: string; // UTC, „2026-12-19T12:00Z"
  competitions: Array<{
    status: { type: { state: string; shortDetail?: string } };
    competitors: Array<{
      homeAway: string;
      score?: string;
      team: { displayName?: string; shortDisplayName?: string; name?: string };
    }>;
  }>;
}

export type EspnFetcher = (espnLeague: string, date: string) => Promise<EspnEvent[]>;

export const fetchEspnDay: EspnFetcher = async (espnLeague, date) => {
  const res = await axios.get(
    `https://site.api.espn.com/apis/site/v2/sports/soccer/${espnLeague}/scoreboard`,
    { params: { dates: date }, timeout: 15000 }
  );
  return res.data?.events ?? [];
};

/** Name words for pairing: lowercase, umlauts folded, short tokens and
 * club prefixes dropped („1. FC Köln" → koln). */
export function nameWords(...names: Array<string | undefined>): Set<string> {
  const words = new Set<string>();
  for (const name of names) {
    for (const word of (name ?? "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)) {
      if (word.length >= 4 && !/^\d+$/.test(word)) {
        words.add(word);
      }
    }
  }
  return words;
}

/** The YYYYMMDD date of a kickoff in German local time. */
export function berlinDate(time: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(time));
  return parts.replace(/-/g, "");
}

/** Whether OpenLigaDB is behind on this match: kicked off, no final yet. */
function needsOverlay(match: MatchData, now: number): boolean {
  const start = kickoff(match);
  const hasFinal = (match.matchResults?.length ?? 0) > 1;
  return start !== undefined && start <= now && !match.matchIsFinished && !hasFinal;
}

type Side = EspnEvent["competitions"][0]["competitors"][0];

function sides(event: EspnEvent): { home?: Side; away?: Side } {
  const competitors = event.competitions[0]?.competitors ?? [];
  return {
    home: competitors.find((c) => c.homeAway === "home"),
    away: competitors.find((c) => c.homeAway === "away"),
  };
}

function shares(a: Set<string>, b: Set<string>): boolean {
  for (const word of a) {
    if (b.has(word)) {
      return true;
    }
  }
  return false;
}

/** The ESPN event of a match among the day's events, or undefined. */
export function pairEvent(match: MatchData, events: EspnEvent[], taken: Set<EspnEvent>): EspnEvent | undefined {
  const start = kickoff(match);
  const sameKickoff = events.filter((event) => !taken.has(event) && Date.parse(event.date) === start);
  const home = nameWords(match.team1.teamName, match.team1.shortName);
  const away = nameWords(match.team2.teamName, match.team2.shortName);
  const byName = sameKickoff.find((event) => {
    const { home: h, away: a } = sides(event);
    return (
      shares(home, nameWords(h?.team.displayName, h?.team.shortDisplayName, h?.team.name)) ||
      shares(away, nameWords(a?.team.displayName, a?.team.shortDisplayName, a?.team.name))
    );
  });
  return byName ?? (sameKickoff.length === 1 ? sameKickoff[0] : undefined);
}

/** Lays an ESPN event over an OpenLigaDB match (score, state, clock). */
export function overlay(match: MatchData, event: EspnEvent): MatchData {
  const status = event.competitions[0]?.status.type;
  const state = status?.state === "in" ? "in" : status?.state === "post" ? "post" : "pre";
  const { home, away } = sides(event);
  return {
    ...match,
    live: {
      state,
      home: Number(home?.score ?? 0) || 0,
      away: Number(away?.score ?? 0) || 0,
      clock: state === "in" ? status?.shortDetail : undefined,
    },
  };
}

/**
 * A matchday fetcher: OpenLigaDB's matchday with the ESPN live state
 * laid over every match OpenLigaDB is behind on.
 */
export function withEspnLive(
  options: { base?: MatchdayFetcher; espn?: EspnFetcher; clock?: () => number } = {}
): MatchdayFetcher {
  const base = options.base ?? fetchMatchday;
  const espn = options.espn ?? fetchEspnDay;
  const clock = options.clock ?? Date.now;
  return async (league) => {
    const matches = await base(league);
    const espnLeague = ESPN_LEAGUES[league];
    const now = clock();
    if (!espnLeague) {
      return matches;
    }
    const days = new Set<string>();
    for (const match of matches) {
      if (needsOverlay(match, now)) {
        days.add(berlinDate(kickoff(match) as number));
      }
    }
    const events: EspnEvent[] = [];
    for (const day of days) {
      try {
        events.push(...(await espn(espnLeague, day)));
      } catch (error: any) {
        console.error(`[Livescore] ESPN ${espnLeague} ${day} failed, OpenLigaDB only:`, error?.message ?? error);
      }
    }
    if (!events.length) {
      return matches;
    }
    const taken = new Set<EspnEvent>();
    return matches.map((match) => {
      if (!needsOverlay(match, now)) {
        return match;
      }
      const event = pairEvent(match, events, taken);
      if (!event) {
        return match;
      }
      taken.add(event);
      return overlay(match, event);
    });
  };
}
