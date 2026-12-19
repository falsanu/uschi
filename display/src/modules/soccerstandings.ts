import axios from "axios";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";
import { replaceUmlaute } from "@uschi/shared";

/**
 * Soccer standings (issue #78): the league table and the top scorers of
 * bl1 / bl2 from OpenLigaDB, as two more pages next to the matchday.
 * Both refresh every 10 min with a guarded fetch (a failure keeps the
 * last data, ADR-0001 / #17); the fetchers are injectable for tests.
 *
 * The favorite team (SOCCER_FAVORITE_TEAM, default Hertha) is drawn in
 * white on every soccer page - matchday, table row and its scorers.
 * The scorers endpoint carries no club, so the club comes from the
 * season's match data: every goal there names its scorer, and the side
 * whose score went up is the club (own goals skipped).
 */

const UPDATE_MS = 10 * 60 * 1000;
/** The season's match data is ~400 KB: the scorer clubs refresh hourly. */
const CLUBS_MS = 60 * 60 * 1000;

export const LEAGUE_RED = 0xc12a22; // the league headline, as on the matchday
export const TEXT_BLUE = 0x075078; // the matchday's text color
export const FAVORITE_WHITE = 0xffffff;
const ZONE_UP = 0x1f9d3a; // Champions League / promotion
const ZONE_PLAYOFF = 0xd98a00; // relegation playoff
const ZONE_DOWN = 0xc12a22; // relegation
export const RANK_GRAY = 0x5a5a5a; // also the matchday's kickoff time (#102)

/** Short names too long for a table column, in their usual short form. */
const SHORTER_NAMES: Record<string, string> = {
  Kaiserslautern: "K'lautern",
};

export function tableName(row: { shortName?: string; teamName: string }): string {
  const name = (row.shortName || row.teamName).trim();
  return replaceUmlaute(SHORTER_NAMES[name] ?? name);
}

export const LEAGUE_TITLES: Record<string, string> = {
  bl1: "1. Bundesliga",
  bl2: "2. Bundesliga",
};

export interface TableRow {
  teamName: string;
  shortName: string;
  points: number;
  matches: number;
  goalDiff: number;
}

export interface GoalGetter {
  goalGetterId?: number;
  goalGetterName: string;
  goalCount: number;
}

/** The parts of a match the scorer-club lookup reads. */
export interface SeasonMatch {
  team1: { teamName: string };
  team2: { teamName: string };
  goals: Array<{
    scoreTeam1?: number | null;
    scoreTeam2?: number | null;
    goalGetterID?: number | null;
    goalGetterName?: string | null;
    isOwnGoal?: boolean | null;
  }>;
}

export interface StandingsClient {
  table(league: string, season: number): Promise<TableRow[]>;
  goalGetters(league: string, season: number): Promise<GoalGetter[]>;
  matches(league: string, season: number): Promise<SeasonMatch[]>;
}

export const openLigaClient: StandingsClient = {
  async table(league, season) {
    const res = await axios.get(`https://api.openligadb.de/getbltable/${league}/${season}`, { timeout: 15000 });
    return res.data;
  },
  async goalGetters(league, season) {
    const res = await axios.get(`https://api.openligadb.de/getgoalgetters/${league}/${season}`, { timeout: 15000 });
    return res.data;
  },
  async matches(league, season) {
    const res = await axios.get(`https://api.openligadb.de/getmatchdata/${league}/${season}`, { timeout: 30000 });
    return res.data;
  },
};

/** The season's start year: from July on the running year, else the one before. */
export function seasonFor(date: Date): number {
  return date.getMonth() >= 6 ? date.getFullYear() : date.getFullYear() - 1;
}

/** Whether a team name belongs to the favorite (case-insensitive substring). */
export function isFavorite(favorite: string | undefined, ...names: Array<string | undefined>): boolean {
  const needle = favorite?.trim().toLowerCase();
  if (!needle) {
    return false;
  }
  return names.some((name) => (name ?? "").toLowerCase().includes(needle));
}

/** The table zone color of a rank: up, playoff, down or plain. */
export function zoneColor(league: string, rank: number, teams: number): number {
  if (rank >= teams - 1) {
    return ZONE_DOWN; // the last two go down in both leagues
  }
  if (rank === teams - 2) {
    return ZONE_PLAYOFF;
  }
  if (league === "bl1") {
    return rank <= 4 ? ZONE_UP : RANK_GRAY;
  }
  if (rank <= 2) {
    return ZONE_UP;
  }
  return rank === 3 ? ZONE_PLAYOFF : RANK_GRAY;
}

/** A scorer with competition rank (equal goals share the rank) and club. */
export interface RankedScorer {
  rank: number;
  name: string;
  goals: number;
  club?: string;
}

/**
 * Scorer id (or name) → club, by majority over the season's goals:
 * the side whose score went up scored; own goals count for no one.
 */
export function scorerClubs(matches: SeasonMatch[]): Map<string, string> {
  const counts = new Map<string, Map<string, number>>();
  for (const match of matches) {
    let prev1 = 0;
    let prev2 = 0;
    for (const goal of match.goals ?? []) {
      const s1 = goal.scoreTeam1;
      const s2 = goal.scoreTeam2;
      if (typeof s1 !== "number" || typeof s2 !== "number") {
        continue;
      }
      const club = s1 > prev1 ? match.team1.teamName : s2 > prev2 ? match.team2.teamName : undefined;
      prev1 = s1;
      prev2 = s2;
      if (!club || goal.isOwnGoal) {
        continue;
      }
      for (const key of scorerKeys(goal.goalGetterID ?? undefined, goal.goalGetterName ?? undefined)) {
        const perClub = counts.get(key) ?? new Map<string, number>();
        perClub.set(club, (perClub.get(club) ?? 0) + 1);
        counts.set(key, perClub);
      }
    }
  }
  const result = new Map<string, string>();
  for (const [key, perClub] of counts) {
    const best = [...perClub.entries()].sort((a, b) => b[1] - a[1])[0];
    result.set(key, best[0]);
  }
  return result;
}

function scorerKeys(id?: number, name?: string): string[] {
  const keys: string[] = [];
  if (typeof id === "number" && id > 0) {
    keys.push(`id:${id}`);
  }
  if (name) {
    keys.push(`name:${name.trim()}`);
  }
  return keys;
}

/** The top `limit` scorers: goals descending, ties alphabetical, shared ranks. */
export function rankScorers(
  scorers: GoalGetter[],
  limit: number,
  clubs: Map<string, string> = new Map()
): RankedScorer[] {
  const sorted = scorers
    .filter((s) => s.goalGetterName && s.goalCount > 0)
    .slice()
    .sort((a, b) => b.goalCount - a.goalCount || a.goalGetterName.localeCompare(b.goalGetterName, "de"));
  const ranked: RankedScorer[] = [];
  sorted.slice(0, limit).forEach((s, i) => {
    const prev = ranked[i - 1];
    const rank = prev && prev.goals === s.goalCount ? prev.rank : i + 1;
    const club = scorerKeys(s.goalGetterId, s.goalGetterName)
      .map((key) => clubs.get(key))
      .find((c) => c !== undefined);
    ranked.push({ rank, name: s.goalGetterName.trim(), goals: s.goalCount, club });
  });
  return ranked;
}

/** Shared lifecycle: guarded fetch now, then every UPDATE_MS. */
abstract class PollingModule implements Module {
  abstract readonly name: string;
  private updater: NodeJS.Timeout | null = null;

  async start(): Promise<void> {
    await this.guardedUpdate();
    if (this.updater) {
      clearInterval(this.updater);
    }
    this.updater = setInterval(() => void this.guardedUpdate(), UPDATE_MS);
  }

  stop(): void {
    if (this.updater) {
      clearInterval(this.updater);
      this.updater = null;
    }
  }

  private async guardedUpdate(): Promise<void> {
    try {
      await this.update();
    } catch (error: any) {
      console.error(`[${this.name}] update failed, keeping last data:`, error?.message ?? error);
    }
  }

  protected abstract update(): Promise<void>;
  abstract draw(renderer: Renderer, area: DrawArea): void;
}

export interface StandingsOptions {
  favorite?: string;
  client?: StandingsClient;
  now?: () => Date;
}

/**
 * The league table on one page: headline plus two columns of 9 in the
 * 4x6 font (1-9 left, 10-18 right) - rank in its zone color, short
 * name, goal difference and points; the favorite's row in white.
 */
export class SoccerTableModule extends PollingModule {
  readonly name: string;
  private rows: TableRow[] = [];
  private client: StandingsClient;
  private now: () => Date;
  private favorite?: string;

  constructor(
    private league: string,
    private fonts: { textFont: FontInstance; smallFont: FontInstance },
    options: StandingsOptions = {}
  ) {
    super();
    this.name = `soccer-table-${league}`;
    this.client = options.client ?? openLigaClient;
    this.now = options.now ?? (() => new Date());
    this.favorite = options.favorite;
  }

  protected async update(): Promise<void> {
    const rows = await this.client.table(this.league, seasonFor(this.now()));
    if (Array.isArray(rows) && rows.length) {
      this.rows = rows;
    }
  }

  draw(renderer: Renderer, area: DrawArea): void {
    const title = `${LEAGUE_TITLES[this.league] ?? this.league} Tabelle`;
    renderer.font(this.fonts.textFont).fgColor(LEAGUE_RED);
    renderer.drawText(title, area.x, area.y);
    if (!this.rows.length) {
      renderer.fgColor(TEXT_BLUE).drawText("keine Daten", area.x, area.y + 14);
      return;
    }
    const small = this.fonts.smallFont;
    const lineHeight = small.height() + 1;
    const top = area.y + this.fonts.textFont.height() + 4;
    const perColumn = Math.ceil(this.rows.length / 2);
    const gap = 4;
    const columnWidth = Math.floor((area.width - gap) / 2);
    renderer.font(small);
    this.rows.forEach((row, i) => {
      const column = Math.floor(i / perColumn);
      const x0 = area.x + column * (columnWidth + gap);
      const y = top + (i % perColumn) * lineHeight;
      const rank = i + 1;
      const favorite = isFavorite(this.favorite, row.teamName, row.shortName);
      const textColor = favorite ? FAVORITE_WHITE : TEXT_BLUE;

      const rankText = String(rank).padStart(2, " ");
      renderer.fgColor(zoneColor(this.league, rank, this.rows.length)).drawText(rankText, x0, y);

      const points = String(row.points);
      const diff = row.goalDiff > 0 ? `+${row.goalDiff}` : String(row.goalDiff);
      const pointsX = x0 + columnWidth - small.stringWidth(points);
      const diffX = pointsX - small.stringWidth(" ") - small.stringWidth(diff);
      const nameX = x0 + small.stringWidth("00") + 2;
      const name = fit(tableName(row), small, diffX - nameX - 2);

      renderer.fgColor(textColor);
      renderer.drawText(name, nameX, y);
      renderer.drawText(diff, diffX, y);
      renderer.drawText(points, pointsX, y);
    });
  }
}

/**
 * The top scorers: headline plus the top 9 in the 5x8 font - shared
 * rank, name, goals; players of the favorite club in white.
 */
export class SoccerScorersModule extends PollingModule {
  static readonly TOP = 9;
  readonly name: string;
  private scorers: GoalGetter[] = [];
  private clubs = new Map<string, string>();
  private clubsAt: number | null = null;
  private client: StandingsClient;
  private now: () => Date;
  private favorite?: string;

  constructor(
    private league: string,
    private fonts: { textFont: FontInstance; smallFont: FontInstance },
    options: StandingsOptions = {}
  ) {
    super();
    this.name = `soccer-scorers-${league}`;
    this.client = options.client ?? openLigaClient;
    this.now = options.now ?? (() => new Date());
    this.favorite = options.favorite;
  }

  protected async update(): Promise<void> {
    const season = seasonFor(this.now());
    const scorers = await this.client.goalGetters(this.league, season);
    if (Array.isArray(scorers)) {
      this.scorers = scorers;
    }
    // the clubs only matter for the favorite highlight
    const due = this.clubsAt === null || this.now().getTime() - this.clubsAt >= CLUBS_MS;
    if (this.favorite && due) {
      try {
        this.clubs = scorerClubs(await this.client.matches(this.league, season));
        this.clubsAt = this.now().getTime();
      } catch (error: any) {
        console.error(`[${this.name}] scorer clubs failed, keeping last:`, error?.message ?? error);
      }
    }
  }

  ranked(): RankedScorer[] {
    return rankScorers(this.scorers, SoccerScorersModule.TOP, this.clubs);
  }

  draw(renderer: Renderer, area: DrawArea): void {
    const font = this.fonts.textFont;
    const title = `Torschuetzen ${LEAGUE_TITLES[this.league] ?? this.league}`;
    renderer.font(font).fgColor(LEAGUE_RED);
    renderer.drawText(title, area.x, area.y);
    const ranked = this.ranked();
    if (!ranked.length) {
      renderer.fgColor(TEXT_BLUE).drawText("keine Daten", area.x, area.y + 14);
      return;
    }
    const top = area.y + font.height() + 4;
    const available = area.height - (top - area.y);
    const lineHeight = Math.max(font.height(), Math.floor(available / SoccerScorersModule.TOP));
    const nameX = area.x + font.stringWidth("00 ");
    ranked.forEach((scorer, i) => {
      const y = top + i * lineHeight;
      const favorite = isFavorite(this.favorite, scorer.club);
      renderer.fgColor(favorite ? FAVORITE_WHITE : TEXT_BLUE);
      const sameAsAbove = i > 0 && ranked[i - 1].rank === scorer.rank;
      // a shared rank is written once, like a printed scorer list
      if (!sameAsAbove) {
        renderer.drawText(String(scorer.rank).padStart(2, " "), area.x, y);
      }
      const goals = String(scorer.goals);
      const goalsX = area.x + area.width - font.stringWidth(goals);
      const name = fit(replaceUmlaute(scorer.name), font, goalsX - nameX - font.stringWidth(" "));
      renderer.drawText(name, nameX, y);
      renderer.drawText(goals, goalsX, y);
    });
  }
}

/** Cuts text to maxWidth, marking the cut with a trailing dot. */
export function fit(text: string, font: FontInstance, maxWidth: number): string {
  if (font.stringWidth(text) <= maxWidth) {
    return text;
  }
  let out = text;
  while (out.length > 1 && font.stringWidth(out + ".") > maxWidth) {
    out = out.slice(0, -1);
  }
  return out.trimEnd() + ".";
}
