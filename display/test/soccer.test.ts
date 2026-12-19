import { afterEach, describe, expect, it, vi } from "vitest";
import { LIVE_GREEN, SoccerModule, scoreParts } from "../src/modules/soccer";
import { FAVORITE_WHITE, LEAGUE_RED, RANK_GRAY, TEXT_BLUE } from "../src/modules/soccerstandings";
import { GOAL_HIGHLIGHT_MS, IDLE_POLL_MS, LIVE_POLL_MS, MatchData } from "../src/modules/livescore";

const KICKOFF = Date.parse("2026-12-19T12:00:00Z");
const MIN = 60 * 1000;
const fakeFont = { height: () => 6, stringWidth: (text: string) => text.length * 4 } as any;
const fonts = { textFont: fakeFont, smallFont: fakeFont };

function match(overrides: Partial<MatchData> = {}): MatchData {
  return {
    matchID: 1,
    matchDateTime: "2026-12-19T13:00:00",
    matchDateTimeUTC: "2026-12-19T12:00:00Z",
    matchIsFinished: false,
    team1: { shortName: "St. Pauli", teamName: "FC St. Pauli" },
    team2: { shortName: "Hertha", teamName: "Hertha BSC" },
    goals: [],
    ...overrides,
  };
}

describe("scoreParts", () => {
  it("shows the kickoff before the match, the colon in the middle", () => {
    expect(scoreParts(match(), KICKOFF - MIN)).toEqual([" Sa 13", ":00 "]);
  });

  it("shows 0:0 for a live match without goals and the running score", () => {
    expect(scoreParts(match(), KICKOFF + MIN)).toEqual([" 0 :", " 0 "]);
    expect(scoreParts(match({ goals: [{ scoreTeam1: 2, scoreTeam2: 1 }] }), KICKOFF + 80 * MIN)).toEqual([
      " 2 :",
      " 1 ",
    ]);
  });

  it("falls back to dashes without a kickoff date", () => {
    expect(scoreParts(match({ matchDateTime: undefined, matchDateTimeUTC: undefined }), KICKOFF)).toEqual([
      " - :",
      " - ",
    ]);
  });
});

describe("SoccerModule", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function module(data: () => MatchData[], now: () => number, favorite = "Hertha") {
    const fetcher = vi.fn(async () => data());
    return { soccer: new SoccerModule("bl2", fonts, fetcher, favorite, now), fetcher };
  }

  it("colors rows: goal red over live green over favorite white over blue", async () => {
    let now = KICKOFF + 10 * MIN;
    let data = [match()];
    const { soccer } = module(() => data, () => now);
    await soccer.start();
    soccer.stop();
    expect(soccer.rowColor(data[0], now)).toBe(LIVE_GREEN);

    data = [match({ goals: [{ scoreTeam1: 0, scoreTeam2: 1 }] })];
    now += MIN;
    await soccer.start();
    soccer.stop();
    expect(soccer.rowColor(data[0], now)).toBe(LEAGUE_RED);
    expect(soccer.rowColor(data[0], now + GOAL_HIGHLIGHT_MS)).toBe(LIVE_GREEN);

    expect(soccer.rowColor(match(), KICKOFF - MIN)).toBe(FAVORITE_WHITE);
    const other = match({ team2: { shortName: "Kiel", teamName: "Holstein Kiel" } });
    expect(soccer.rowColor(other, KICKOFF - MIN)).toBe(TEXT_BLUE);
  });

  it("polls every minute during a match and every 10 min otherwise", async () => {
    vi.useFakeTimers();
    let now = KICKOFF + 10 * MIN;
    const { soccer, fetcher } = module(() => [match()], () => now);
    await soccer.start();
    expect(fetcher).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(LIVE_POLL_MS);
    expect(fetcher).toHaveBeenCalledTimes(2);

    now = KICKOFF + 4 * 60 * MIN; // long over
    await vi.advanceTimersByTimeAsync(LIVE_POLL_MS);
    expect(fetcher).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(IDLE_POLL_MS - 1);
    expect(fetcher).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetcher).toHaveBeenCalledTimes(4);
    soccer.stop();
  });

  it("keeps the last matchday when a poll fails", async () => {
    let fail = false;
    const now = KICKOFF + 10 * MIN;
    const fetcher = vi.fn(async () => {
      if (fail) {
        throw new Error("timeout");
      }
      return [match({ goals: [{ scoreTeam1: 1, scoreTeam2: 0 }] })];
    });
    const soccer = new SoccerModule("bl2", fonts, fetcher, "Hertha", () => now);
    await soccer.start();
    fail = true;
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await soccer.start();
    error.mockRestore();
    soccer.stop();
    const texts: string[] = [];
    const renderer = {
      font: () => renderer,
      fgColor: () => renderer,
      drawText: (text: string) => texts.push(text),
      width: () => 192,
    } as any;
    soccer.draw(renderer, { x: 0, y: 0, width: 192, height: 100 } as any);
    expect(texts).toContain(" 1 :");
  });

  it("draws the kickoff time in gray, the teams in the row color", async () => {
    const now = KICKOFF - 60 * MIN;
    const soccer = new SoccerModule("bl2", fonts, async () => [match()], "Hertha", () => now);
    await soccer.start();
    soccer.stop();
    const drawn: Array<[string, number]> = [];
    let color = 0;
    const renderer = {
      font: () => renderer,
      fgColor: (value: number) => {
        color = value;
        return renderer;
      },
      drawText: (text: string) => drawn.push([text, color]),
      width: () => 192,
    } as any;
    soccer.draw(renderer, { x: 0, y: 0, width: 192, height: 100 } as any);
    expect(drawn).toContainEqual([" Sa 13", RANK_GRAY]);
    expect(drawn).toContainEqual([":00 ", RANK_GRAY]);
    expect(drawn).toContainEqual(["St. Pauli", FAVORITE_WHITE]);
    expect(drawn).toContainEqual(["Hertha", FAVORITE_WHITE]);
  });
});
