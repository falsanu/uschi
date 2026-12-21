import { afterEach, describe, expect, it } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import {
  CommuteDestination,
  CommuteJourney,
  CommuteLeg,
  CommuteModule,
  SPITTELMARKT,
  commuteConfigFromEnv,
  delayMinutes,
  fitText,
  formatTime,
  leaveInMinutes,
  lineColor,
  parseJourneys,
  selectJourneys,
  shortStopName,
  targetParams,
} from "../src/modules/commute";
import { CommuteTarget, findPerson, readCommute } from "../src/commute-file";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const font = { stringWidth: (t: string) => t.length * 5, height: () => 8 };
const fonts = { titleFont: font, textFont: font, smallFont: font };
const area = { x: 3, y: 27, width: 186, height: 82 };

/** 2026-12-21, Berlin time (UTC+1) */
const at = (hhmm: string) => new Date(`2026-12-21T${hhmm}:00+01:00`);

function walk(from: string, to: string, dep: string, arr: string): CommuteLeg {
  return {
    walking: true,
    origin: from,
    destination: to,
    departure: at(dep),
    plannedDeparture: at(dep),
    arrival: at(arr),
    cancelled: false,
  };
}

function ride(
  line: string,
  product: string,
  from: string,
  to: string,
  dep: string,
  arr: string,
  extra: Partial<CommuteLeg> = {}
): CommuteLeg {
  return {
    walking: false,
    line,
    product,
    origin: from,
    destination: to,
    departure: at(dep),
    plannedDeparture: at(dep),
    arrival: at(arr),
    cancelled: false,
    ...extra,
  };
}

/** walk 8 min, M2 to Alex, change, U2 to Spittelmarkt */
function viaAlex(start: string, offset = 0, extra: Partial<CommuteLeg> = {}): CommuteJourney {
  const t = (minutes: number) => {
    const d = new Date(at(start).getTime() + (minutes + offset) * 60000);
    return formatTime(d);
  };
  return {
    legs: [
      walk("Zuhause", "Prenzlauer Promenade/Am Steinberg (Berlin)", t(0), t(8)),
      ride("M2", "tram", "Prenzlauer Promenade/Am Steinberg (Berlin)", "S+U Alexanderplatz Bhf/Dircksenstr. (Berlin)", t(8), t(24), extra),
      walk("S+U Alexanderplatz Bhf/Dircksenstr. (Berlin)", "S+U Alexanderplatz Bhf (Berlin)", t(24), t(26)),
      ride("U2", "subway", "S+U Alexanderplatz Bhf (Berlin)", "U Spittelmarkt (Berlin)", t(28), t(33)),
    ],
  };
}

describe("leaveInMinutes", () => {
  it("counts from the door (walk included) minus the buffer", () => {
    expect(leaveInMinutes(viaAlex("07:40"), at("07:30"), 2)).toBe(8);
    expect(leaveInMinutes(viaAlex("07:40"), at("07:38"), 2)).toBe(0);
    expect(leaveInMinutes(viaAlex("07:40"), at("07:39"), 2)).toBe(-1);
  });
});

describe("selectJourneys", () => {
  it("drops missed journeys, sorts by arrival, keeps three", () => {
    const now = at("07:30");
    const missed = viaAlex("07:31");
    const late = viaAlex("07:50");
    const early = viaAlex("07:40");
    const later = viaAlex("08:00");
    const latest = viaAlex("08:10");
    const shown = selectJourneys([late, missed, latest, early, later], now, 2);
    expect(shown).toEqual([early, late, later]);
  });

  it("puts a cancelled journey after the working ones", () => {
    const cancelled = viaAlex("07:40", 0, { cancelled: true });
    const working = viaAlex("07:50");
    expect(selectJourneys([cancelled, working], at("07:30"), 2)).toEqual([working, cancelled]);
  });
});

describe("delayMinutes", () => {
  it("is the real-time departure minus the plan, never negative", () => {
    expect(delayMinutes(ride("M2", "tram", "a", "b", "07:44", "08:00", { plannedDeparture: at("07:40") }))).toBe(4);
    expect(delayMinutes(ride("M2", "tram", "a", "b", "07:39", "08:00", { plannedDeparture: at("07:40") }))).toBe(0);
  });
});

describe("lineColor", () => {
  it("uses the U-Bahn line color, else the product color, grey for walks", () => {
    expect(lineColor({ walking: false, line: "U2", product: "subway" })).toBe(0xda421e);
    expect(lineColor({ walking: false, line: "M2", product: "tram" })).toBe(0xbe1414);
    expect(lineColor({ walking: false, line: "S8", product: "suburban" })).toBe(0x008d4f);
    expect(lineColor({ walking: true })).toBe(0x606060);
  });
});

describe("text helpers", () => {
  it("shortens stop names", () => {
    expect(shortStopName("S+U Alexanderplatz Bhf/Dircksenstr. (Berlin)")).toBe("S+U Alexanderplatz/Dircksenstr.");
    expect(shortStopName("U Spittelmarkt (Berlin) [U2]")).toBe("U Spittelmarkt");
    expect(shortStopName("Am Weißen See (Berlin)")).toBe("Am Weissen See");
  });

  it("cuts text to the width", () => {
    expect(fitText("Alexanderplatz", font, 30)).toBe("Alexan");
    expect(fitText("Alex", font, 30)).toBe("Alex");
  });

  it("formats Berlin time", () => {
    expect(formatTime(new Date("2026-12-21T06:05:00Z"))).toBe("07:05");
  });
});

describe("parseJourneys", () => {
  it("maps the HAFAS legs, cancelled legs keep their planned time", () => {
    const [journey] = parseJourneys({
      journeys: [
        {
          legs: [
            {
              walking: true,
              origin: { type: "location", address: "Zuhause" },
              destination: { name: "Prenzlauer Promenade/Am Steinberg (Berlin)" },
              departure: "2026-12-21T07:40:00+01:00",
              plannedDeparture: "2026-12-21T07:40:00+01:00",
              arrival: "2026-12-21T07:48:00+01:00",
              plannedArrival: "2026-12-21T07:48:00+01:00",
            },
            {
              line: { name: "M2", product: "tram" },
              origin: { name: "Prenzlauer Promenade/Am Steinberg (Berlin)" },
              destination: { name: "U Spittelmarkt (Berlin)" },
              departure: null,
              plannedDeparture: "2026-12-21T07:48:00+01:00",
              arrival: null,
              plannedArrival: "2026-12-21T08:10:00+01:00",
              cancelled: true,
            },
          ],
        },
      ],
    });
    expect(journey.legs[0]).toMatchObject({ walking: true, origin: "Zuhause", cancelled: false });
    expect(journey.legs[1]).toMatchObject({ walking: false, line: "M2", product: "tram", cancelled: true });
    expect(journey.legs[1].departure).toEqual(at("07:48"));
    expect(journey.legs[1].arrival).toEqual(at("08:10"));
  });
});

describe("commuteConfigFromEnv", () => {
  it("needs COMMUTE_FROM as lat,lon and defaults the rest", () => {
    expect(commuteConfigFromEnv({})).toBeNull();
    expect(commuteConfigFromEnv({ COMMUTE_FROM: "Zuhause" })).toBeNull();
    expect(commuteConfigFromEnv({ COMMUTE_FROM: "52.5, 13.4" })).toEqual({
      from: "52.5, 13.4",
      to: SPITTELMARKT,
      bufferMin: 2,
    });
    expect(
      commuteConfigFromEnv({ COMMUTE_FROM: "52.5,13.4", COMMUTE_TO: "900100003", COMMUTE_BUFFER_MIN: "5" })
    ).toEqual({ from: "52.5,13.4", to: "900100003", bufferMin: 5 });
  });
});

describe("CommuteModule", () => {
  const started: CommuteModule[] = [];
  afterEach(() => {
    destination = { label: "Jan", target: spittelmarkt };
    while (started.length) {
      started.pop()?.stop();
    }
  });

  const spittelmarkt: CommuteTarget = { type: "stop", id: SPITTELMARKT, name: "U Spittelmarkt (Berlin)" };
  let destination: CommuteDestination | null = { label: "Jan", target: spittelmarkt };

  async function startModule(
    fetcher: (d: Date, t: CommuteTarget) => Promise<CommuteJourney[]>,
    now = at("07:30")
  ) {
    const module = new CommuteModule({ from: "52.5,13.4" }, fonts, () => destination, fetcher, () => now);
    await module.start();
    started.push(module);
    return module;
  }

  it("asks for journeys from the earliest door time (now + buffer)", async () => {
    const asked: Date[] = [];
    await startModule(async (d) => {
      asked.push(d);
      return [];
    });
    expect(asked).toEqual([at("07:32")]);
  });

  it("asks for the destination's target and re-reads it on every update", async () => {
    const asked: CommuteTarget[] = [];
    const module = await startModule(async (_d, t) => {
      asked.push(t);
      return [viaAlex("07:40")];
    });
    const alex: CommuteTarget = { type: "stop", id: "900100003", name: "S+U Alexanderplatz" };
    destination = { label: "Helena", target: alex };
    await module.update();
    expect(asked).toEqual([spittelmarkt, alex]);
  });

  it("shows whose ride it is top right", async () => {
    const module = await startModule(async () => [viaAlex("07:40")]);
    const renderer = new MemoryRenderer(192, 128);
    module.draw(renderer, area);
    expect(renderer.textOps.map((op) => op.text)).toContain("Jan");
  });

  it("says so when the person has no destination", async () => {
    destination = null;
    const module = await startModule(async () => [viaAlex("07:40")]);
    const renderer = new MemoryRenderer(192, 128);
    module.draw(renderer, area);
    expect(renderer.textOps.map((op) => op.text)).toEqual(["Kein Ziel eingetragen"]);
  });

  it("draws „Los in X min“, the arrival, the line names and two alternatives", async () => {
    const module = await startModule(async () => [
      viaAlex("07:40"),
      viaAlex("07:50", 0, { departure: at("07:58"), plannedDeparture: at("07:55") }),
      viaAlex("08:00", 0, { cancelled: true }),
    ]);
    const renderer = new MemoryRenderer(192, 128);
    module.draw(renderer, area);
    const texts = renderer.textOps.map((op) => op.text);
    expect(texts).toContain("Los in 8 min");
    expect(texts).toContain("an 08:13");
    expect(texts).toContain("M2");
    expect(texts).toContain("U2");
    expect(texts).toContain("07:48"); // M2 departure under the timeline
    expect(texts).toContain("+3"); // the delayed alternative
    expect(texts).toContain("an 08:33"); // the cancelled one, sorted last
    expect(renderer.litPixelCount()).toBeGreaterThan(0);
  });

  it("says „Jetzt los!“ when there is no time left", async () => {
    const module = await startModule(async () => [viaAlex("07:32")]);
    const renderer = new MemoryRenderer(192, 128);
    module.draw(renderer, area);
    expect(renderer.textOps.map((op) => op.text)).toContain("Jetzt los!");
  });

  it("follows the school flag: no polling while hidden, a fetch as soon as it shows", async () => {
    let school = false;
    let calls = 0;
    const module = new CommuteModule(
      { from: "52.5,13.4" },
      fonts,
      () => destination,
      async () => {
        calls++;
        return [viaAlex("07:40")];
      },
      () => at("07:30"),
      () => school
    );
    await module.start();
    started.push(module);
    expect(module.active()).toBe(false);
    expect(calls).toBe(0);
    school = true;
    expect(module.active()).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toBe(1);
    expect(module.shown()).toHaveLength(1);
  });

  it("keeps the last journeys when an update fails", async () => {
    let fail = false;
    const module = await startModule(async () => {
      if (fail) {
        throw new Error("offline");
      }
      return [viaAlex("07:40")];
    });
    fail = true;
    await module.update();
    expect(module.shown()).toHaveLength(1);
  });

  it("shows a hint when nothing is reachable", async () => {
    const module = await startModule(async () => []);
    const renderer = new MemoryRenderer(192, 128);
    module.draw(renderer, area);
    expect(renderer.textOps.map((op) => op.text)).toEqual(["Keine Verbindung gefunden", "Jan"]);
  });
});

describe("targetParams", () => {
  it("asks for a stop by id, an address or POI by coordinates", () => {
    expect(targetParams({ type: "stop", id: "900100013", name: "U Spittelmarkt" })).toEqual({ to: "900100013" });
    expect(targetParams({ type: "address", name: "Torstr. 1", latitude: 52.5, longitude: 13.4 })).toEqual({
      "to.address": "Torstr. 1",
      "to.latitude": 52.5,
      "to.longitude": 13.4,
    });
    expect(targetParams({ type: "poi", id: "9001", name: "Schule", latitude: 52.5, longitude: 13.4 })).toEqual({
      "to.id": "9001",
      "to.name": "Schule",
      "to.latitude": 52.5,
      "to.longitude": 13.4,
    });
  });
});

describe("commute file", () => {
  const write = (data: unknown) => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "commute-")), "commute.json");
    fs.writeFileSync(file, typeof data === "string" ? data : JSON.stringify(data));
    return file;
  };

  it("is empty when missing or broken", () => {
    expect(readCommute("/nonexistent/commute.json")).toEqual({ people: {} });
    expect(readCommute(write("{nope"))).toEqual({ people: {} });
  });

  it("keeps valid people and the on-demand target, drops broken entries", () => {
    const file = write({
      people: {
        Jan: { target: { type: "stop", id: "900100013", name: "U Spittelmarkt" }, school: true },
        Helena: { target: { type: "address", name: "ohne Koordinaten" } },
        Karina: { target: { type: "poi", id: "1", name: "Halle", latitude: 52.5, longitude: 13.4 } },
      },
      onDemand: { type: "stop", id: "900100003", name: "Alexanderplatz" },
    });
    const data = readCommute(file);
    expect(Object.keys(data.people)).toEqual(["Jan", "Karina"]);
    expect(data.people.Jan.school).toBe(true);
    expect(data.people.Karina.school).toBe(false);
    expect(data.onDemand?.name).toBe("Alexanderplatz");
    expect(findPerson(file, "jan")?.name).toBe("Jan");
    expect(findPerson(file, "helena")).toBeNull();
  });
});
