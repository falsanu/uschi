import { describe, expect, it, vi } from "vitest";
import { EspnEvent, berlinDate, nameWords, pairEvent, withEspnLive } from "../src/modules/espn";
import { MatchData, matchState, nextPollMs, score, teamLine, LIVE_POLL_MS, IDLE_POLL_MS } from "../src/modules/livescore";

const KICKOFF = Date.parse("2026-12-19T12:00:00Z");
const MIN = 60 * 1000;

function match(home: [string, string], away: [string, string], overrides: Partial<MatchData> = {}): MatchData {
  return {
    matchDateTime: "2026-12-19T13:00:00",
    matchDateTimeUTC: "2026-12-19T12:00:00Z",
    matchIsFinished: false,
    team1: { teamName: home[0], shortName: home[1] },
    team2: { teamName: away[0], shortName: away[1] },
    matchResults: [],
    goals: [],
    ...overrides,
  };
}

function event(home: string, away: string, state: string, scores: [string, string], detail = "37'", date = "2026-12-19T12:00Z"): EspnEvent {
  return {
    date,
    competitions: [
      {
        status: { type: { state, shortDetail: detail } },
        competitors: [
          { homeAway: "away", score: scores[1], team: { displayName: away } },
          { homeAway: "home", score: scores[0], team: { displayName: home } },
        ],
      },
    ],
  };
}

// the three bl2 13:00 matches of 2026-12-19, as OpenLigaDB and ESPN name them
const pauli = match(["FC St. Pauli", "St. Pauli"], ["Hertha BSC", "Hertha"]);
const ksc = match(["Karlsruher SC", "Karlsruhe"], ["Dynamo Dresden", "Dresden"]);
const wob = match(["VfL Wolfsburg", "Wolfsburg"], ["DSC Arminia Bielefeld", "Bielefeld"]);
const espnDay = [
  event("Wolfsburg", "Arminia Bielefeld", "in", ["1", "1"]),
  event("Karlsruher SC", "Dynamo Dresden", "in", ["1", "2"]),
  event("St. Pauli", "Hertha Berlin", "in", ["0", "1"]),
];

describe("nameWords / pairEvent", () => {
  it("folds umlauts and drops short words and numbers", () => {
    expect([...nameWords("1. FC Köln")]).toEqual(["koln"]);
    expect([...nameWords("FC Bayern München")]).toEqual(["bayern", "munchen"]);
  });

  it("pairs same-kickoff matches by a shared name word", () => {
    const taken = new Set<EspnEvent>();
    expect(pairEvent(pauli, espnDay, taken)).toBe(espnDay[2]);
    expect(pairEvent(ksc, espnDay, taken)).toBe(espnDay[1]);
    expect(pairEvent(wob, espnDay, taken)).toBe(espnDay[0]);
  });

  it("pairs English names through the other team („Bayern Munich“ – Bremen)", () => {
    const bayern = match(["FC Bayern München", "Bayern"], ["SV Werder Bremen", "Bremen"]);
    const munich = event("Bayern Munich", "Werder Bremen", "post", ["2", "0"]);
    expect(pairEvent(bayern, [munich], new Set())).toBe(munich);
  });

  it("falls back to the only event at that kickoff, never across kickoffs", () => {
    const koeln = match(["1. FC Nürnberg", "Nürnberg"], ["1. FC Köln", "Köln"]);
    const english = event("Nuremberg", "Cologne", "in", ["0", "0"]);
    expect(pairEvent(koeln, [english], new Set())).toBe(english);
    const later = event("Nuremberg", "Cologne", "in", ["0", "0"], "37'", "2026-12-19T14:30Z");
    expect(pairEvent(koeln, [later], new Set())).toBeUndefined();
  });

  it("dates a kickoff in German local time", () => {
    expect(berlinDate(Date.parse("2026-12-18T19:30:00Z"))).toBe("20261218");
    expect(berlinDate(Date.parse("2026-12-19T23:30:00Z"))).toBe("20261220");
  });
});

describe("withEspnLive", () => {
  it("lays the ESPN score and clock over running matches", async () => {
    const espn = vi.fn(async () => espnDay);
    const fetch = withEspnLive({ base: async () => [pauli, ksc, wob], espn, clock: () => KICKOFF + 37 * MIN });
    const [p, k] = await fetch("bl2");
    expect(espn).toHaveBeenCalledWith("ger.2", "20261219");
    expect(score(p, KICKOFF + 37 * MIN)).toEqual([0, 1]);
    expect(score(k, KICKOFF + 37 * MIN)).toEqual([1, 2]);
    expect(teamLine(p, KICKOFF + 37 * MIN, false)).toBe("St. Pauli 0:1 Hertha 37'");
  });

  it("does not ask ESPN before kickoff or for finished matches", async () => {
    const espn = vi.fn(async () => espnDay);
    const done = match(["FC Bayern München", "Bayern"], ["SV Werder Bremen", "Bremen"], {
      matchIsFinished: true,
      matchDateTimeUTC: "2026-12-18T19:30:00Z",
    });
    const fetch = withEspnLive({ base: async () => [pauli, done], espn, clock: () => KICKOFF - MIN });
    expect(await fetch("bl1")).toEqual([pauli, done]);
    expect(espn).not.toHaveBeenCalled();
  });

  it("keeps the OpenLigaDB data when ESPN fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetch = withEspnLive({
      base: async () => [pauli],
      espn: async () => {
        throw new Error("timeout");
      },
      clock: () => KICKOFF + 10 * MIN,
    });
    expect(await fetch("bl2")).toEqual([pauli]);
    error.mockRestore();
  });

  it("uses the ESPN state over the clock", async () => {
    const now = KICKOFF + 100 * MIN;
    const fetch = withEspnLive({
      base: async () => [pauli],
      espn: async () => [event("St. Pauli", "Hertha Berlin", "post", ["1", "2"], "FT")],
      clock: () => now,
    });
    const [p] = await fetch("bl2");
    expect(matchState(p, now)).toBe("finished");
    expect(teamLine(p, now, false)).toBe("Endstand: St. Pauli 1:2 Hertha");
    expect(nextPollMs([p], now)).toBe(IDLE_POLL_MS);
  });

  it("keeps polling live through a delayed kickoff", async () => {
    const now = KICKOFF + 5 * MIN;
    const fetch = withEspnLive({
      base: async () => [pauli],
      espn: async () => [event("St. Pauli", "Hertha Berlin", "pre", ["0", "0"], "Scheduled")],
      clock: () => now,
    });
    const [p] = await fetch("bl2");
    expect(matchState(p, now)).toBe("scheduled");
    expect(teamLine(p, now, false)).toBeNull();
    expect(nextPollMs([p], now)).toBe(LIVE_POLL_MS);
  });

  it("passes leagues without an ESPN code through", async () => {
    const espn = vi.fn(async () => espnDay);
    const fetch = withEspnLive({ base: async () => [pauli], espn, clock: () => KICKOFF + MIN });
    expect(await fetch("bl3")).toEqual([pauli]);
    expect(espn).not.toHaveBeenCalled();
  });
});
