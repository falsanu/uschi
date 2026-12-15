import { describe, expect, it, vi } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import {
  SoccerTableModule,
  SoccerScorersModule,
  StandingsClient,
  TableRow,
  GoalGetter,
  SeasonMatch,
  seasonFor,
  isFavorite,
  zoneColor,
  scorerClubs,
  rankScorers,
  fit,
  tableName,
  FAVORITE_WHITE,
  TEXT_BLUE,
} from "../src/modules/soccerstandings";
import { SoccerModule } from "../src/modules/soccer";

const textFont = { stringWidth: (t: string) => t.length * 5, height: () => 8 };
const smallFont = { stringWidth: (t: string) => t.length * 4, height: () => 6 };
const fonts = { textFont, smallFont };
const area = { x: 3, y: 27, width: 186, height: 88 };
const december = () => new Date(2026, 11, 15);

const TEAMS = [
  "Hertha BSC", "Schalke", "Kiel", "Magdeburg", "Nürnberg", "Bochum",
  "Fürth", "Wolfsburg", "Bielefeld", "Cottbus", "Braunschweig", "Heidenheim",
  "Darmstadt", "Kaiserslautern", "Karlsruhe", "Münster", "Ulm", "Regensburg",
];

function table(): TableRow[] {
  return TEAMS.map((name, i) => ({
    teamName: name,
    shortName: name.split(" ")[0],
    points: 40 - i * 2,
    matches: 17,
    goalDiff: 10 - i,
  }));
}

class FakeClient implements StandingsClient {
  rows: TableRow[] | Error = table();
  scorers: GoalGetter[] | Error = [];
  seasonMatches: SeasonMatch[] | Error = [];
  calls = { table: [] as number[], scorers: 0, matches: 0 };

  async table(_league: string, season: number) {
    this.calls.table.push(season);
    if (this.rows instanceof Error) throw this.rows;
    return this.rows;
  }
  async goalGetters() {
    this.calls.scorers++;
    if (this.scorers instanceof Error) throw this.scorers;
    return this.scorers;
  }
  async matches() {
    this.calls.matches++;
    if (this.seasonMatches instanceof Error) throw this.seasonMatches;
    return this.seasonMatches;
  }
}

/** The text drawn at a given text op, with the color set when drawn. */
class ColorRenderer extends MemoryRenderer {
  readonly colored: Array<{ text: string; x: number; y: number; color: number }> = [];
  drawText(text: string, x: number, y: number) {
    this.colored.push({ text, x, y, color: this.readFgColor() });
    return super.drawText(text, x, y);
  }
}

describe("seasonFor", () => {
  it("from July on is the running year, before that the previous", () => {
    expect(seasonFor(new Date(2026, 11, 15))).toBe(2026);
    expect(seasonFor(new Date(2026, 6, 1))).toBe(2026);
    expect(seasonFor(new Date(2026, 5, 30))).toBe(2025);
    expect(seasonFor(new Date(2027, 0, 10))).toBe(2026);
  });
});

describe("isFavorite", () => {
  it("matches a case-insensitive part of any name", () => {
    expect(isFavorite("Hertha", "Hertha BSC")).toBe(true);
    expect(isFavorite("hertha", "Schalke", "HERTHA BSC")).toBe(true);
    expect(isFavorite("Hertha", "Schalke", undefined)).toBe(false);
  });

  it("no favorite highlights nothing", () => {
    expect(isFavorite(undefined, "Hertha BSC")).toBe(false);
    expect(isFavorite("  ", "Hertha BSC")).toBe(false);
  });
});

describe("zoneColor", () => {
  it("bl1: top 4 up, 16 playoff, 17-18 down", () => {
    expect(zoneColor("bl1", 4, 18)).toBe(zoneColor("bl1", 1, 18));
    expect(zoneColor("bl1", 5, 18)).not.toBe(zoneColor("bl1", 1, 18));
    expect(zoneColor("bl1", 16, 18)).not.toBe(zoneColor("bl1", 17, 18));
    expect(zoneColor("bl1", 17, 18)).toBe(zoneColor("bl1", 18, 18));
  });

  it("bl2: top 2 up, 3 and 16 playoff", () => {
    expect(zoneColor("bl2", 2, 18)).toBe(zoneColor("bl1", 1, 18));
    expect(zoneColor("bl2", 3, 18)).toBe(zoneColor("bl2", 16, 18));
    expect(zoneColor("bl2", 4, 18)).toBe(zoneColor("bl1", 10, 18));
  });
});

describe("scorerClubs", () => {
  const match = (goals: SeasonMatch["goals"]): SeasonMatch => ({
    team1: { teamName: "VfL Bochum" },
    team2: { teamName: "Hertha BSC" },
    goals,
  });

  it("assigns each goal to the side whose score went up", () => {
    const clubs = scorerClubs([
      match([
        { scoreTeam1: 0, scoreTeam2: 1, goalGetterID: 7, goalGetterName: "J. Brekalo" },
        { scoreTeam1: 1, scoreTeam2: 1, goalGetterID: 9, goalGetterName: "P. Hofmann" },
      ]),
    ]);
    expect(clubs.get("id:7")).toBe("Hertha BSC");
    expect(clubs.get("name:J. Brekalo")).toBe("Hertha BSC");
    expect(clubs.get("id:9")).toBe("VfL Bochum");
  });

  it("skips own goals and goals without a score", () => {
    const clubs = scorerClubs([
      match([
        { scoreTeam1: 1, scoreTeam2: 0, goalGetterID: 3, goalGetterName: "Pechvogel", isOwnGoal: true },
        { scoreTeam1: null, scoreTeam2: null, goalGetterID: 4, goalGetterName: "Unbekannt" },
      ]),
    ]);
    expect(clubs.has("id:3")).toBe(false);
    expect(clubs.has("id:4")).toBe(false);
  });

  it("a transferred player goes to the club with most goals", () => {
    const clubs = scorerClubs([
      { team1: { teamName: "A" }, team2: { teamName: "B" }, goals: [{ scoreTeam1: 1, scoreTeam2: 0, goalGetterID: 1 }] },
      { team1: { teamName: "C" }, team2: { teamName: "B" }, goals: [
        { scoreTeam1: 0, scoreTeam2: 1, goalGetterID: 1 },
        { scoreTeam1: 0, scoreTeam2: 2, goalGetterID: 1 },
      ] },
    ]);
    expect(clubs.get("id:1")).toBe("B");
  });
});

describe("rankScorers", () => {
  const scorers: GoalGetter[] = [
    { goalGetterId: 3, goalGetterName: "Zeta", goalCount: 8 },
    { goalGetterId: 1, goalGetterName: "Alpha", goalCount: 13 },
    { goalGetterId: 2, goalGetterName: "Beta", goalCount: 8 },
    { goalGetterId: 4, goalGetterName: "Gamma", goalCount: 11 },
    { goalGetterId: 5, goalGetterName: "Null", goalCount: 0 },
  ];

  it("sorts by goals, ties alphabetically, with shared competition ranks", () => {
    const ranked = rankScorers(scorers, 9);
    expect(ranked.map((s) => [s.rank, s.name, s.goals])).toEqual([
      [1, "Alpha", 13],
      [2, "Gamma", 11],
      [3, "Beta", 8],
      [3, "Zeta", 8],
    ]);
  });

  it("cuts at the limit", () => {
    expect(rankScorers(scorers, 2)).toHaveLength(2);
  });

  it("attaches the club by id, falling back to the name", () => {
    const clubs = new Map([
      ["id:2", "Hertha BSC"],
      ["name:Zeta", "Schalke"],
    ]);
    const ranked = rankScorers(scorers, 9, clubs);
    expect(ranked.find((s) => s.name === "Beta")?.club).toBe("Hertha BSC");
    expect(ranked.find((s) => s.name === "Zeta")?.club).toBe("Schalke");
    expect(ranked.find((s) => s.name === "Alpha")?.club).toBeUndefined();
  });
});

describe("tableName", () => {
  it("replaces umlauts and shortens Kaiserslautern", () => {
    expect(tableName({ shortName: "Nürnberg", teamName: "1. FC Nürnberg" })).toBe("Nuernberg");
    expect(tableName({ shortName: "Kaiserslautern", teamName: "1. FC Kaiserslautern" })).toBe("K'lautern");
    expect(tableName({ shortName: "", teamName: "Hertha BSC" })).toBe("Hertha BSC");
  });

  it("every real short name fits its column uncut", () => {
    // the longest short names of 2026/27 (bl1 + bl2)
    for (const shortName of ["Union Berlin", "Braunschweig", "Kaiserslautern", "Elversberg"]) {
      const name = tableName({ shortName, teamName: shortName });
      // column 91 px minus rank (10 px) and "-21 30" (24 px) and gaps
      expect(smallFont.stringWidth(name)).toBeLessThanOrEqual(91 - 10 - 24 - 6);
    }
  });
});

describe("fit", () => {
  it("keeps short text and cuts long text with a dot", () => {
    expect(fit("Hertha", smallFont, 100)).toBe("Hertha");
    const cut = fit("Borussia Moenchengladbach", smallFont, 40);
    expect(cut.endsWith(".")).toBe(true);
    expect(smallFont.stringWidth(cut)).toBeLessThanOrEqual(40);
  });
});

describe("SoccerTableModule", () => {
  it("asks for the current season", async () => {
    const client = new FakeClient();
    const module = new SoccerTableModule("bl2", fonts, { client, now: december });
    await module.start();
    module.stop();
    expect(client.calls.table).toEqual([2026]);
  });

  it("draws all 18 teams in two columns of 9 inside the area", async () => {
    const client = new FakeClient();
    const module = new SoccerTableModule("bl2", fonts, { client, now: december, favorite: "Hertha" });
    await module.start();
    module.stop();
    const renderer = new ColorRenderer();
    module.draw(renderer, area);
    const expected = table().map((row) => tableName(row));
    const names = renderer.colored.filter((op) => expected.includes(op.text));
    expect(names).toHaveLength(18);
    const leftX = names[0].x;
    const rightX = names[9].x;
    expect(rightX).toBeGreaterThan(leftX + 80);
    expect(names.slice(0, 9).every((op) => op.x === leftX)).toBe(true);
    // rows 1 and 10 share a line, row 9 is the last line of the left column
    expect(names[9].y).toBe(names[0].y);
    for (const op of renderer.colored) {
      expect(op.y + smallFont.height()).toBeLessThanOrEqual(area.y + area.height);
      expect(op.x).toBeGreaterThanOrEqual(area.x);
      expect(op.x + smallFont.stringWidth(op.text)).toBeLessThanOrEqual(area.x + area.width);
    }
  });

  it("draws the favorite's row in white, the others in blue", async () => {
    const client = new FakeClient();
    const module = new SoccerTableModule("bl2", fonts, { client, now: december, favorite: "Hertha" });
    await module.start();
    module.stop();
    const renderer = new ColorRenderer();
    module.draw(renderer, area);
    expect(renderer.colored.find((op) => op.text === "Hertha")?.color).toBe(FAVORITE_WHITE);
    expect(renderer.colored.find((op) => op.text === "+10")?.color).toBe(FAVORITE_WHITE);
    expect(renderer.colored.find((op) => op.text === "Schalke")?.color).toBe(TEXT_BLUE);
  });

  it("a failed fetch keeps the last table and never throws", async () => {
    const client = new FakeClient();
    const module = new SoccerTableModule("bl1", fonts, { client, now: december });
    await module.start();
    module.stop();
    client.rows = new Error("offline");
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(module.start()).resolves.toBeUndefined();
    module.stop();
    spy.mockRestore();
    const renderer = new ColorRenderer();
    module.draw(renderer, area);
    expect(renderer.colored.some((op) => op.text === "Hertha")).toBe(true);
  });

  it("without data it says so", () => {
    const module = new SoccerTableModule("bl1", fonts, { client: new FakeClient() });
    const renderer = new ColorRenderer();
    module.draw(renderer, area);
    expect(renderer.textOps.map((op) => op.text)).toContain("keine Daten");
  });
});

describe("SoccerScorersModule", () => {
  function client(): FakeClient {
    const c = new FakeClient();
    c.scorers = [
      { goalGetterId: 1, goalGetterName: "B. Zivzivadze", goalCount: 8 },
      { goalGetterId: 2, goalGetterName: "J. Brekalo", goalCount: 8 },
      { goalGetterId: 3, goalGetterName: "F. Reese", goalCount: 7 },
      ...Array.from({ length: 10 }, (_, i) => ({ goalGetterId: 10 + i, goalGetterName: `Spieler ${i}`, goalCount: 3 })),
    ];
    c.seasonMatches = [
      {
        team1: { teamName: "VfL Bochum" },
        team2: { teamName: "Hertha BSC" },
        goals: [{ scoreTeam1: 0, scoreTeam2: 1, goalGetterID: 2, goalGetterName: "J. Brekalo" }],
      },
    ];
    return c;
  }

  it("shows the top 9 with shared ranks written once", async () => {
    const module = new SoccerScorersModule("bl2", fonts, { client: client(), now: december, favorite: "Hertha" });
    await module.start();
    module.stop();
    expect(module.ranked()).toHaveLength(9);
    const renderer = new ColorRenderer();
    module.draw(renderer, area);
    const ranks = renderer.colored.filter((op) => /^ ?\d+$/.test(op.text) && op.x === area.x);
    // 1 (Brekalo+Zivzivadze share it), 3 (Reese), 4 (the 3-goal group)
    expect(ranks.map((op) => op.text.trim())).toEqual(["1", "3", "4"]);
    for (const op of renderer.colored) {
      expect(op.y + textFont.height()).toBeLessThanOrEqual(area.y + area.height);
    }
  });

  it("draws the favorite club's scorers in white", async () => {
    const module = new SoccerScorersModule("bl2", fonts, { client: client(), now: december, favorite: "Hertha" });
    await module.start();
    module.stop();
    const renderer = new ColorRenderer();
    module.draw(renderer, area);
    expect(renderer.colored.find((op) => op.text === "J. Brekalo")?.color).toBe(FAVORITE_WHITE);
    expect(renderer.colored.find((op) => op.text === "B. Zivzivadze")?.color).toBe(TEXT_BLUE);
  });

  it("loads the season's matches only hourly, and not at all without a favorite", async () => {
    let now = new Date(2026, 11, 15, 12, 0);
    const c = client();
    const module = new SoccerScorersModule("bl2", fonts, { client: c, now: () => now, favorite: "Hertha" });
    await module.start();
    now = new Date(2026, 11, 15, 12, 30);
    await module.start();
    expect(c.calls.matches).toBe(1);
    now = new Date(2026, 11, 15, 13, 1);
    await module.start();
    module.stop();
    expect(c.calls.matches).toBe(2);
    expect(c.calls.scorers).toBe(3);

    const plain = client();
    const noFavorite = new SoccerScorersModule("bl2", fonts, { client: plain, now: december });
    await noFavorite.start();
    noFavorite.stop();
    expect(plain.calls.matches).toBe(0);
  });

  it("failing match data keeps the list, just without highlight", async () => {
    const c = client();
    c.seasonMatches = new Error("timeout");
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const module = new SoccerScorersModule("bl2", fonts, { client: c, now: december, favorite: "Hertha" });
    await module.start();
    module.stop();
    spy.mockRestore();
    expect(module.ranked()).toHaveLength(9);
    expect(module.ranked().every((s) => s.club === undefined)).toBe(true);
  });
});

describe("SoccerModule favorite", () => {
  it("draws the favorite's match in white, other matches in blue", async () => {
    const matches = [
      {
        leagueName: "2. Bundesliga",
        team1: { shortName: "Bochum", teamName: "VfL Bochum" },
        team2: { shortName: "Hertha", teamName: "Hertha BSC" },
        goals: [],
      },
      {
        team1: { shortName: "Kiel", teamName: "Holstein Kiel" },
        team2: { shortName: "Ulm", teamName: "SSV Ulm" },
        goals: [],
      },
    ];
    const module = new SoccerModule("bl2", fonts, async () => matches as any, "Hertha");
    vi.spyOn(console, "log").mockImplementation(() => {});
    await module.start();
    module.stop();
    const renderer = new ColorRenderer();
    module.draw(renderer, area);
    expect(renderer.colored.find((op) => op.text === "Hertha")?.color).toBe(FAVORITE_WHITE);
    expect(renderer.colored.find((op) => op.text === "Bochum")?.color).toBe(FAVORITE_WHITE);
    expect(renderer.colored.find((op) => op.text === "Kiel")?.color).toBe(TEXT_BLUE);
  });
});
