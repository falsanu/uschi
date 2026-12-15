import axios from "axios";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";
import { replaceUmlaute, drawTextLine } from "@uschi/shared";
import { isFavorite, FAVORITE_WHITE, TEXT_BLUE } from "./soccerstandings.js";

type MatchResult = { pointsTeam1: number; pointsTeam2: number };
type Goal = { scoreTeam1?: number; scoreTeam2?: number };
type MatchData = {
  team1: { shortName: string; teamName: string };
  team2: { shortName: string; teamName: string };
  matchResults?: MatchResult[];
  goals: Goal[];
};

/**
 * Soccer: the current matchday for one league (bl1 / bl2) from openligadb.
 * The two-pass team1/team2 layout is ported unchanged from the GUI era -
 * the visuals are proven, only the drawing surface changed.
 */
export class SoccerModule implements Module {
  readonly name: string;
  private league: string;
  private matchDay: MatchData[] = [];
  private leagueName = "";
  private updater: NodeJS.Timeout | null = null;
  private font: FontInstance;
  private smallFont: FontInstance;
  private fetcher: (league: string) => Promise<MatchData[]>;
  /** The favorite team's match is drawn in white (#78). */
  private favorite?: string;

  constructor(
    league: string,
    fonts: { textFont: FontInstance; smallFont: FontInstance },
    fetcher?: (league: string) => Promise<MatchData[]>,
    favorite?: string
  ) {
    this.favorite = favorite;
    this.league = league;
    this.name = `soccer-${league}`;
    this.font = fonts.textFont;
    this.smallFont = fonts.smallFont;
    this.fetcher = fetcher ?? defaultMatchdayFetch;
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
      this.matchDay = await this.fetcher(this.league);
      this.leagueName = this.matchDay[0]
        ? replaceUmlaute((this.matchDay[0] as any).leagueName ?? "")
        : "";
      console.log(`[Soccer] ${this.league}: ${this.matchDay.length} matches`);
    } catch (error: any) {
      console.error("[Soccer] update failed, keeping last data:", error?.message ?? error);
    }
  }

  draw(renderer: Renderer, area: DrawArea): void {
    if (!this.matchDay.length) {
      renderer.font(this.font);
      renderer.drawText(`no data ${this.league}`, area.x + 10, area.y + 10);
      return;
    }
    renderer.font(this.font);
    renderer.fgColor(0xc12a22);
    drawTextLine(renderer, this.leagueName, area.x, area.y, this.font, area.width, true);

    const nameHeight = this.font.height() + 5;
    const top = area.y + nameHeight + 1;
    const boxHeight = Math.floor((area.height - nameHeight - 1) / this.matchDay.length);
    renderer.font(this.smallFont);

    const half = renderer.width() / 2;
    this.matchDay.forEach((match, i) => {
      const y0 = top + i * boxHeight;

      const r = match.matchResults?.[match.matchResults.length - 1];
      const hasFinalResult = match.matchResults !== undefined && match.matchResults.length > 1 && r !== undefined;
      const goals1 = hasFinalResult
        ? ` ${r.pointsTeam1} :`
        : match.goals.length > 0 && match.goals[match.goals.length - 1].scoreTeam1 !== undefined
          ? ` ${match.goals[match.goals.length - 1].scoreTeam1} :`
          : " - :";
      const goals2 = hasFinalResult
        ? ` ${r.pointsTeam2} `
        : match.goals.length > 0 && match.goals[match.goals.length - 1].scoreTeam2 !== undefined
          ? ` ${match.goals[match.goals.length - 1].scoreTeam2} `
          : " - ";

      const team1 = (match.team1.shortName || match.team1.teamName).trim();
      const team2 = (match.team2.shortName || match.team2.teamName).trim();
      const favorite = isFavorite(
        this.favorite,
        match.team1.teamName,
        match.team1.shortName,
        match.team2.teamName,
        match.team2.shortName
      );
      renderer.fgColor(favorite ? FAVORITE_WHITE : TEXT_BLUE);

      renderer.drawText(goals1, half - this.smallFont.stringWidth(goals1), y0);
      renderer.drawText(team1, half - this.smallFont.stringWidth(team1) - this.smallFont.stringWidth(goals1), y0);
      renderer.drawText(goals2, half, y0);
      renderer.drawText(team2, half + this.smallFont.stringWidth(goals2), y0);
    });
  }
}

async function defaultMatchdayFetch(league: string): Promise<MatchData[]> {
  const res = await axios.get(`https://api.openligadb.de/getmatchdata/${league}/0/0`);
  return res.data;
}
