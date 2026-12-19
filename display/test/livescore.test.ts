import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FINAL_VISIBLE_MS,
  GOAL_HIGHLIGHT_MS,
  GoalTracker,
  IDLE_POLL_MS,
  LIVE_POLL_MS,
  MATCH_WINDOW_MS,
  MatchData,
  TeamLiveScore,
  formatKickoff,
  matchState,
  nextPollMs,
  score,
  teamLine,
} from "../src/modules/livescore";

// St. Pauli - Hertha, Sa 19.12.2026 13:00 (12:00 UTC)
const KICKOFF = Date.parse("2026-12-19T12:00:00Z");
const MIN = 60 * 1000;

function match(overrides: Partial<MatchData> = {}): MatchData {
  return {
    matchID: 1,
    leagueName: "2. Fußball-Bundesliga 2026/2027",
    matchDateTime: "2026-12-19T13:00:00",
    matchDateTimeUTC: "2026-12-19T12:00:00Z",
    matchIsFinished: false,
    team1: { shortName: "St. Pauli", teamName: "FC St. Pauli" },
    team2: { shortName: "Hertha", teamName: "Hertha BSC" },
    matchResults: [],
    goals: [],
    ...overrides,
  };
}

const goal = (scoreTeam1: number, scoreTeam2: number) => ({ scoreTeam1, scoreTeam2 });

describe("matchState", () => {
  it("is scheduled before kickoff, live in the window, finished after", () => {
    expect(matchState(match(), KICKOFF - 1)).toBe("scheduled");
    expect(matchState(match(), KICKOFF)).toBe("live");
    expect(matchState(match(), KICKOFF + MATCH_WINDOW_MS - 1)).toBe("live");
    expect(matchState(match(), KICKOFF + MATCH_WINDOW_MS)).toBe("finished");
  });

  it("is finished as soon as OpenLigaDB flags it", () => {
    expect(matchState(match({ matchIsFinished: true }), KICKOFF + 100 * MIN)).toBe("finished");
  });

  it("reads a UTC time without zone suffix as UTC", () => {
    expect(matchState(match({ matchDateTimeUTC: "2026-12-19T12:00:00" }), KICKOFF + MIN)).toBe("live");
  });
});

describe("nextPollMs", () => {
  it("polls on the live cadence while a match is live", () => {
    expect(nextPollMs([match()], KICKOFF + 10 * MIN)).toBe(LIVE_POLL_MS);
  });

  it("polls idle when nothing runs and no kickoff is near", () => {
    expect(nextPollMs([match({ matchIsFinished: true })], KICKOFF + 3 * 60 * MIN)).toBe(IDLE_POLL_MS);
    expect(nextPollMs([], KICKOFF)).toBe(IDLE_POLL_MS);
  });

  it("wakes up at the next kickoff, not up to ten minutes later", () => {
    expect(nextPollMs([match()], KICKOFF - 4 * MIN)).toBe(4 * MIN);
    expect(nextPollMs([match()], KICKOFF - 10 * 1000)).toBe(LIVE_POLL_MS);
  });
});

describe("score", () => {
  it("is null before kickoff and 0:0 for a live match without goals", () => {
    expect(score(match(), KICKOFF - MIN)).toBeNull();
    expect(score(match(), KICKOFF + MIN)).toEqual([0, 0]);
  });

  it("takes the last goal's running score while live", () => {
    expect(score(match({ goals: [goal(1, 0), goal(1, 1)] }), KICKOFF + 50 * MIN)).toEqual([1, 1]);
  });

  it("prefers the final result once there are half time and end results", () => {
    const final = match({
      goals: [goal(1, 0)],
      matchResults: [
        { pointsTeam1: 1, pointsTeam2: 0 },
        { pointsTeam1: 2, pointsTeam2: 2 },
      ],
    });
    expect(score(final, KICKOFF + 120 * MIN)).toEqual([2, 2]);
  });
});

describe("formatKickoff", () => {
  it("shows weekday and local time", () => {
    expect(formatKickoff(match())).toBe("Sa 13:00");
    expect(formatKickoff(match({ matchDateTime: "2026-12-18T20:30:00" }))).toBe("Fr 20:30");
  });

  it("is empty without a date", () => {
    expect(formatKickoff(match({ matchDateTime: undefined }))).toBe("");
  });
});

describe("GoalTracker", () => {
  it("does not flag goals on the first observation", () => {
    const tracker = new GoalTracker();
    const m = match({ goals: [goal(1, 0)] });
    tracker.observe([m], KICKOFF + 30 * MIN);
    expect(tracker.recentGoal(m, KICKOFF + 30 * MIN)).toBe(false);
  });

  it("flags a new goal for two minutes", () => {
    const tracker = new GoalTracker();
    const now = KICKOFF + 30 * MIN;
    tracker.observe([match()], now);
    const scored = match({ goals: [goal(0, 1)] });
    tracker.observe([scored], now + MIN);
    expect(tracker.recentGoal(scored, now + MIN)).toBe(true);
    expect(tracker.recentGoal(scored, now + MIN + GOAL_HIGHLIGHT_MS - 1)).toBe(true);
    expect(tracker.recentGoal(scored, now + MIN + GOAL_HIGHLIGHT_MS)).toBe(false);
  });

  it("ignores a disallowed goal (score going down)", () => {
    const tracker = new GoalTracker();
    const now = KICKOFF + 30 * MIN;
    tracker.observe([match({ goals: [goal(1, 0)] })], now);
    const corrected = match();
    tracker.observe([corrected], now + MIN);
    expect(tracker.recentGoal(corrected, now + MIN)).toBe(false);
  });
});

describe("teamLine", () => {
  it("is null before kickoff (no preview)", () => {
    expect(teamLine(match(), KICKOFF - MIN, false)).toBeNull();
  });

  it("shows the live score, with TOR! after a goal", () => {
    const m = match({ goals: [goal(0, 1)] });
    expect(teamLine(m, KICKOFF + 20 * MIN, false)).toBe("St. Pauli 0:1 Hertha live");
    expect(teamLine(m, KICKOFF + 20 * MIN, true)).toBe("TOR! St. Pauli 0:1 Hertha live");
  });

  it("shows the final score once finished", () => {
    const m = match({ matchIsFinished: true, goals: [goal(1, 2)] });
    expect(teamLine(m, KICKOFF + 2 * 60 * MIN, true)).toBe("Endstand: St. Pauli 1:2 Hertha");
  });
});

describe("TeamLiveScore", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function fixture(matches: Record<string, MatchData[] | Error>) {
    let now = KICKOFF + 20 * MIN;
    const fetcher = vi.fn(async (league: string) => {
      const value = matches[league];
      if (value instanceof Error) {
        throw value;
      }
      return value ?? [];
    });
    const live = new TeamLiveScore("Hertha", { fetcher, clock: () => now });
    return {
      live,
      fetcher,
      setNow: (value: number) => {
        now = value;
      },
      setMatches: (league: string, value: MatchData[] | Error) => {
        matches[league] = value;
      },
    };
  }

  it("finds the favorite's match in either league", async () => {
    const { live } = fixture({ bl1: [], bl2: [match({ goals: [goal(0, 1)] })] });
    await live.poll();
    expect(live.line()).toBe("St. Pauli 0:1 Hertha live");
  });

  it("stays dark when the favorite does not play", async () => {
    const { live } = fixture({ bl1: [], bl2: [match({ team2: { shortName: "Kiel", teamName: "Holstein Kiel" } })] });
    await live.poll();
    expect(live.line()).toBeNull();
  });

  it("marks a goal between two polls with TOR!", async () => {
    const { live, setNow, setMatches } = fixture({ bl2: [match()] });
    await live.poll();
    expect(live.line()).toBe("St. Pauli 0:0 Hertha live");
    setMatches("bl2", [match({ goals: [goal(0, 1)] })]);
    setNow(KICKOFF + 21 * MIN);
    await live.poll();
    expect(live.line()).toBe("TOR! St. Pauli 0:1 Hertha live");
    setNow(KICKOFF + 21 * MIN + GOAL_HIGHLIGHT_MS);
    expect(live.line()).toBe("St. Pauli 0:1 Hertha live");
  });

  it("keeps the last data when a poll fails", async () => {
    const { live, setMatches } = fixture({ bl2: [match({ goals: [goal(0, 1)] })] });
    await live.poll();
    setMatches("bl2", new Error("timeout"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await live.poll();
    error.mockRestore();
    expect(live.line()).toBe("St. Pauli 0:1 Hertha live");
  });

  it("shows the final score for 30 min after the observed finish", async () => {
    const { live, setNow, setMatches } = fixture({ bl2: [match({ goals: [goal(1, 2)] })] });
    await live.poll();
    const end = KICKOFF + 112 * MIN;
    setNow(end);
    setMatches("bl2", [match({ matchIsFinished: true, goals: [goal(1, 2)] })]);
    await live.poll();
    expect(live.line()).toBe("Endstand: St. Pauli 1:2 Hertha");
    setNow(end + FINAL_VISIBLE_MS - 1);
    expect(live.line()).toBe("Endstand: St. Pauli 1:2 Hertha");
    setNow(end + FINAL_VISIBLE_MS);
    expect(live.line()).toBeNull();
  });

  it("estimates the end from the kickoff when started after the match", async () => {
    const { live, setNow } = fixture({ bl2: [match({ matchIsFinished: true, goals: [goal(1, 2)] })] });
    setNow(KICKOFF + 120 * MIN);
    await live.poll();
    expect(live.line()).toBe("Endstand: St. Pauli 1:2 Hertha");
    setNow(KICKOFF + 115 * MIN + FINAL_VISIBLE_MS);
    expect(live.line()).toBeNull();
  });

  it("schedules the next poll on the live cadence and stops cleanly", async () => {
    vi.useFakeTimers();
    const { live, fetcher } = fixture({ bl1: [], bl2: [match()] });
    await live.start();
    expect(fetcher).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(LIVE_POLL_MS);
    expect(fetcher).toHaveBeenCalledTimes(4);
    live.stop();
    await vi.advanceTimersByTimeAsync(IDLE_POLL_MS);
    expect(fetcher).toHaveBeenCalledTimes(4);
  });
});
