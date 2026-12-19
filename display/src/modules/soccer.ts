import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";
import { replaceUmlaute, drawTextLine } from "@uschi/shared";
import { isFavorite, FAVORITE_WHITE, TEXT_BLUE, LEAGUE_RED, RANK_GRAY } from "./soccerstandings.js";
import {
  GoalTracker,
  MatchData,
  MatchdayFetcher,
  fetchMatchday,
  formatKickoff,
  matchState,
  nextPollMs,
  score,
} from "./livescore.js";

/** A live match's row (#102), the table's promotion green. */
export const LIVE_GREEN = 0x1f9d3a;

/**
 * Soccer: the current matchday for one league (bl1 / bl2) from openligadb.
 * The two-pass team1/team2 layout is ported unchanged from the GUI era -
 * the visuals are proven, only the drawing surface changed.
 *
 * Livescore (#102): while a match of the matchday runs the data is
 * polled every minute (else every 10 min, see livescore.ts). Row colors,
 * strongest first: a goal in the last 2 min red, a live match green,
 * the favorite white (#78), everything else blue. A match before
 * kickoff shows its kickoff („Sa 15:30") in gray in place of the score.
 */
export class SoccerModule implements Module {
  readonly name: string;
  private league: string;
  private matchDay: MatchData[] = [];
  private leagueName = "";
  private updater: NodeJS.Timeout | null = null;
  private running = false;
  private font: FontInstance;
  private smallFont: FontInstance;
  private fetcher: MatchdayFetcher;
  private clock: () => number;
  private goals = new GoalTracker();
  /** The favorite team's match is drawn in white (#78). */
  private favorite?: string;

  constructor(
    league: string,
    fonts: { textFont: FontInstance; smallFont: FontInstance },
    fetcher?: MatchdayFetcher,
    favorite?: string,
    clock: () => number = Date.now
  ) {
    this.favorite = favorite;
    this.league = league;
    this.name = `soccer-${league}`;
    this.font = fonts.textFont;
    this.smallFont = fonts.smallFont;
    this.fetcher = fetcher ?? fetchMatchday;
    this.clock = clock;
  }

  async start(): Promise<void> {
    // idempotent: a second start() replaces the old timer
    this.stop();
    this.running = true;
    await this.update();
  }

  stop(): void {
    this.running = false;
    if (this.updater) {
      clearTimeout(this.updater);
      this.updater = null;
    }
  }

  private async update(): Promise<void> {
    try {
      this.matchDay = await this.fetcher(this.league);
      this.leagueName = this.matchDay[0] ? replaceUmlaute(this.matchDay[0].leagueName ?? "") : "";
      this.goals.observe(this.matchDay, this.clock());
      console.log(`[Soccer] ${this.league}: ${this.matchDay.length} matches`);
    } catch (error: any) {
      console.error("[Soccer] update failed, keeping last data:", error?.message ?? error);
    }
    if (this.running) {
      this.updater = setTimeout(() => void this.update(), nextPollMs(this.matchDay, this.clock()));
    }
  }

  /** The row color of a match, strongest signal first (#102). */
  rowColor(match: MatchData, now: number): number {
    if (this.goals.recentGoal(match, now)) {
      return LEAGUE_RED;
    }
    if (matchState(match, now) === "live") {
      return LIVE_GREEN;
    }
    const favorite = isFavorite(
      this.favorite,
      match.team1.teamName,
      match.team1.shortName,
      match.team2.teamName,
      match.team2.shortName
    );
    return favorite ? FAVORITE_WHITE : TEXT_BLUE;
  }

  draw(renderer: Renderer, area: DrawArea): void {
    if (!this.matchDay.length) {
      renderer.font(this.font);
      renderer.drawText(`no data ${this.league}`, area.x + 10, area.y + 10);
      return;
    }
    renderer.font(this.font);
    renderer.fgColor(LEAGUE_RED);
    drawTextLine(renderer, this.leagueName, area.x, area.y, this.font, area.width, true);

    const nameHeight = this.font.height() + 5;
    const top = area.y + nameHeight + 1;
    const boxHeight = Math.floor((area.height - nameHeight - 1) / this.matchDay.length);
    renderer.font(this.smallFont);

    const now = this.clock();
    const half = renderer.width() / 2;
    this.matchDay.forEach((match, i) => {
      const y0 = top + i * boxHeight;
      const [goals1, goals2] = scoreParts(match, now);
      const team1 = (match.team1.shortName || match.team1.teamName).trim();
      const team2 = (match.team2.shortName || match.team2.teamName).trim();
      const rowColor = this.rowColor(match, now);
      // the kickoff time in gray, the teams keep the row color (#102)
      const middleColor = score(match, now) ? rowColor : RANK_GRAY;

      renderer.fgColor(middleColor);
      renderer.drawText(goals1, half - this.smallFont.stringWidth(goals1), y0);
      renderer.drawText(goals2, half, y0);
      renderer.fgColor(rowColor);
      renderer.drawText(team1, half - this.smallFont.stringWidth(team1) - this.smallFont.stringWidth(goals1), y0);
      renderer.drawText(team2, half + this.smallFont.stringWidth(goals2), y0);
    });
  }
}

/**
 * The two halves around the panel center: „ 2 :" | „ 1 " for a score,
 * „ Sa 15" | „:30 " before kickoff - the colon stays in the middle.
 */
export function scoreParts(match: MatchData, now: number): [string, string] {
  const current = score(match, now);
  if (current) {
    return [` ${current[0]} :`, ` ${current[1]} `];
  }
  const kickoff = formatKickoff(match);
  const colon = kickoff.lastIndexOf(":");
  if (colon < 0) {
    return [" - :", " - "];
  }
  return [` ${kickoff.slice(0, colon)}`, `${kickoff.slice(colon)} `];
}
