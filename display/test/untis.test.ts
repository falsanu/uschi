import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import {
  UntisClient,
  UntisModule,
  UntisLesson,
  UntisData,
  UntisFeed,
  examKind,
  examsFromIntern,
  examsFromRest,
  homeworkFromResponse,
  markExamLessons,
  dayLabel,
  lessonsFromTimetable,
  normalizeServer,
  totp,
  untisAccountsFromEnv,
  displayedWeek,
  homeworkPages,
  untisTimingFromEnv,
  weekGrid,
  wrapLines,
} from "../src/modules/untis";

const fonts = {
  titleFont: { stringWidth: (t: string) => t.length * 8, height: () => 16 },
  textFont: { stringWidth: (t: string) => t.length * 5, height: () => 8 },
};
const area = { x: 3, y: 27, width: 186, height: 82 };

const lesson = (
  start: string,
  end: string,
  subject: string,
  extra: Partial<UntisLesson> = {}
): UntisLesson => ({
  start: new Date(start),
  end: new Date(end),
  subject,
  room: "R1",
  teacher: "Mül",
  cancelled: false,
  changed: false,
  ...extra,
});

afterEach(() => {
  vi.useRealTimers();
});

describe("untisAccountsFromEnv", () => {
  it("reads one account per kid with shared server and school", () => {
    const accounts = untisAccountsFromEnv({
      UNTIS_KIDS: "Helena Mathilda",
      UNTIS_SERVER: "nessa.webuntis.com",
      UNTIS_SCHOOL: "gym-berlin",
      UNTIS_HELENA_USER: "helena",
      UNTIS_HELENA_PASSWORD: "pw",
      UNTIS_MATHILDA_USER: "mathilda",
      UNTIS_MATHILDA_SECRET: "gezd gnbv",
      UNTIS_MATHILDA_SCHOOL: "gs-berlin",
      UNTIS_MATHILDA_STUDENT_ID: "4711",
    });
    expect(accounts).toEqual([
      {
        name: "Helena",
        server: "https://nessa.webuntis.com",
        school: "gym-berlin",
        user: "helena",
        password: "pw",
        secret: undefined,
        studentId: undefined,
      },
      {
        name: "Mathilda",
        server: "https://nessa.webuntis.com",
        school: "gs-berlin",
        user: "mathilda",
        password: undefined,
        secret: "GEZDGNBV",
        studentId: 4711,
      },
    ]);
  });

  it("supports the single-login shape and skips incomplete kids", () => {
    const warn = vi.fn();
    expect(
      untisAccountsFromEnv(
        { UNTIS_SERVER: "x.webuntis.com", UNTIS_SCHOOL: "s", UNTIS_USER: "u", UNTIS_PASSWORD: "p" },
        warn
      ).map((a) => a.name)
    ).toEqual(["Stundenplan"]);
    expect(
      untisAccountsFromEnv({ UNTIS_KIDS: "Jörg", UNTIS_SERVER: "x", UNTIS_SCHOOL: "s", UNTIS_JOERG_USER: "u" }, warn)
    ).toEqual([]);
    expect(warn).toHaveBeenCalledOnce();
    expect(untisAccountsFromEnv({}, warn)).toEqual([]);
  });

  it("normalizes server URLs", () => {
    expect(normalizeServer("https://nessa.webuntis.com/WebUntis/?school=x")).toBe("https://nessa.webuntis.com");
    expect(normalizeServer("nessa.webuntis.com/")).toBe("https://nessa.webuntis.com");
  });
});

describe("totp", () => {
  it("matches the RFC 6238 SHA1 test vectors", () => {
    // base32 of "12345678901234567890"
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    expect(totp(secret, 59 * 1000, 8)).toBe("94287082");
    expect(totp(secret, 1111111109 * 1000, 8)).toBe("07081804");
    expect(totp(secret, 20000000000 * 1000, 8)).toBe("65353130");
  });
});

describe("lessonsFromTimetable", () => {
  it("maps periods, marks cancellations and changes, merges double lessons", () => {
    const lessons = lessonsFromTimetable([
      { date: 20261214, startTime: 935, endTime: 1020, su: [{ name: "Ma" }], ro: [{ name: "R2" }], te: [{ name: "Sch", orgname: "Mül" }] },
      { date: 20261214, startTime: 800, endTime: 845, su: [{ name: "De" }], ro: [{ name: "R1" }], te: [{ name: "Ab" }] },
      { date: 20261214, startTime: 850, endTime: 935, su: [{ name: "De" }], ro: [{ name: "R1" }], te: [{ name: "Ab" }] },
      { date: 20261214, startTime: 1040, endTime: 1125, code: "cancelled", su: [{ name: "Sp" }] },
      { date: 20261214, startTime: 1130, endTime: 1215, lstext: "Ausflug" },
    ]);
    expect(lessons.map((l) => [l.start.getHours() * 100 + l.start.getMinutes(), l.end.getHours() * 100 + l.end.getMinutes(), l.subject])).toEqual([
      [800, 935, "De"],
      [935, 1020, "Ma"],
      [1040, 1125, "Sp"],
      [1130, 1215, "Ausflug"],
    ]);
    expect(lessons[1].changed).toBe(true);
    expect(lessons[0].changed).toBe(false);
    expect(lessons[2].cancelled).toBe(true);
  });
});

describe("week selection", () => {
  const lessons = [
    lesson("2026-12-11T08:00", "2026-12-11T08:45", "De"),
    lesson("2026-12-14T08:00", "2026-12-14T09:25", "En"),
    lesson("2026-12-14T09:45", "2026-12-14T10:27", "Ge"),
    lesson("2026-12-14T10:27", "2026-12-14T11:10", "PB"),
    lesson("2026-12-15T09:45", "2026-12-15T11:10", "Sp"),
  ];

  it("shows this week until its last lesson, then the next", () => {
    expect(displayedWeek(lessons, new Date("2026-12-11T08:10")).getDate()).toBe(7);
    expect(displayedWeek(lessons, new Date("2026-12-11T12:00")).getDate()).toBe(14);
    expect(displayedWeek(lessons, new Date("2026-12-13T12:00")).getDate()).toBe(14);
  });

  it("builds rows from the start times, a block spans the rows inside it", () => {
    const { starts, cells } = weekGrid(lessons, new Date(2026, 11, 14));
    expect(starts).toEqual([480, 585, 627]);
    expect(cells.find((c) => c.lesson.subject === "Sp")).toMatchObject({ day: 1, firstRow: 1, rowSpan: 2 });
    expect(cells.find((c) => c.lesson.subject === "PB")).toMatchObject({ day: 0, firstRow: 2, rowSpan: 1 });
  });

  it("labels days and wraps long texts", () => {
    const now = new Date("2026-12-11T12:00");
    expect(dayLabel(new Date("2026-12-11T08:00"), now)).toBe("heute");
    expect(dayLabel(new Date("2026-12-12T08:00"), now)).toBe("morgen");
    expect(dayLabel(new Date("2026-12-14T08:00"), now)).toBe("Mo 14.12.");
    expect(wrapLines("eins zwei drei vier", fonts.textFont, 50)).toEqual(["eins zwei", "drei vier"]);
    expect(wrapLines("abcdefghijkl", fonts.textFont, 25)).toEqual(["abcde", "fghij", "kl"]);
  });

  it("packs two homework per page, texts always complete", () => {
    const hw = (text: string) => ({ due: new Date(2026, 11, 16), subject: "Ma", text });
    const small = { stringWidth: (t: string) => t.length * 4, height: () => 6 };
    const layout = { textFont: fonts.textFont, smallFont: small, width: 186, height: 64 };
    const medium = "wort ".repeat(20).trim(); // 100 chars: 3 lines 5x8, 3 lines 4x6
    const long = "wort ".repeat(60).trim(); // 300 chars: alone, 4x6
    expect(homeworkPages([hw("kurz"), hw("auch kurz"), hw(medium), hw(medium), hw(long), hw("kurz")], layout)).toEqual([
      { indices: [0, 1], font: "text" },
      { indices: [2, 3], font: "small" },
      { indices: [4], font: "small" },
      { indices: [5], font: "text" },
    ]);
  });

  it("reads timings from the env with sane fallbacks", () => {
    expect(untisTimingFromEnv({ UNTIS_HOMEWORK_SECONDS: "20", UNTIS_PLAN_SECONDS: "x" })).toEqual({
      planSeconds: 20,
      homeworkSeconds: 20,
      examsSeconds: 15,
    });
  });
});

const feedOf = (data: UntisData | (() => Promise<UntisData>)) =>
  new UntisFeed("Helena", typeof data === "function" ? data : async () => data);

const allFonts = { ...fonts, smallFont: { stringWidth: (t: string) => t.length * 4, height: () => 6 } };
const timing = { planSeconds: 20, homeworkSeconds: 15, examsSeconds: 15 };
const texts = (m: UntisModule) => {
  const r = new MemoryRenderer(192, 128);
  m.draw(r, area);
  for (const t of r.textOps) {
    expect(t.x).toBeGreaterThanOrEqual(area.x);
    expect(t.y).toBeLessThan(area.y + area.height);
  }
  return r.textOps.map((t) => t.text);
};
const at = (time: string) => vi.setSystemTime(new Date(time));
/** Keeps drawing once a second up to the time: the module stays visible. */
const watch = (m: UntisModule, time: string) => {
  const end = new Date(time).getTime();
  for (let t = Date.now() + 1000; t < end; t += 1000) {
    vi.setSystemTime(t);
    texts(m);
  }
  vi.setSystemTime(end);
  return texts(m);
};

describe("UntisModule", () => {
  const data: UntisData = {
    lessons: [
      lesson("2026-12-14T08:00", "2026-12-14T09:25", "De", { exam: "KA" }),
      lesson("2026-12-14T09:45", "2026-12-14T11:10", "Sp", { cancelled: true }),
      lesson("2026-12-15T08:00", "2026-12-15T09:25", "Mu"),
    ],
    homework: [
      { due: new Date(2026, 11, 16), subject: "Ma", text: "Unterschrift der Eltern auf der Klassenarbeit, dazu die Berichtigung aller Aufgaben im Heft" },
      { due: new Date(2026, 11, 17), subject: "Ku", text: "Bild fertig" },
    ],
    exams: [{ start: new Date("2026-12-14T08:00"), end: new Date("2026-12-14T09:25"), subject: "De", kind: "KA", text: "Ballade" }],
  };

  it("runs week grid, one page per homework, exams - each for its time", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    at("2026-12-12T10:00");
    const m = new UntisModule([{ name: "Helena", feed: feedOf(data) }], allFonts, timing);
    await m.start();
    m.stop();

    expect(texts(m)).toEqual(expect.arrayContaining(["Helena", "ab 14.12.", "Mo", "Fr", "08:00", "09:45", "KA De", "Sp", "Mu"]));
    expect(watch(m, "2026-12-12T10:00:19")).toContain("KA De");
    const page = watch(m, "2026-12-12T10:00:20");
    // both fit completely: one page, the whole texts, nothing cut off
    expect(page).toEqual(expect.arrayContaining(["Hausaufgaben 1-2/2", "bis Mi 16.12.", "Ma", "bis Do 17.12.", "Ku", "Bild fertig"]));
    expect(page.join(" ")).toContain("Berichtigung aller Aufgaben im Heft");
    expect(page.join(" ")).not.toContain("…");
    expect(watch(m, "2026-12-12T10:00:35")).toEqual(expect.arrayContaining(["1 Arbeiten", "Mo 14.12. 08:00", "KA De", "Ballade"]));
    expect(watch(m, "2026-12-12T10:00:50")).toContain("ab 14.12.");
  });

  it("shows a short page without homework and the empty hints", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    at("2026-12-12T10:00");
    const m = new UntisModule(
      [{ name: "Helena", feed: feedOf({ lessons: [], homework: [], exams: [] }) }],
      allFonts,
      timing
    );
    await m.start();
    m.stop();
    expect(texts(m)).toContain("Keine Stunden in dieser Woche");
    expect(watch(m, "2026-12-12T10:00:20")).toContain("Keine offenen Hausaufgaben");
    expect(watch(m, "2026-12-12T10:00:25")).toContain("Keine Arbeiten angekündigt");
  });

  it("single-view modules share one feed and pause while hidden", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    at("2026-12-12T10:00");
    const fetcher = vi.fn(async () => data);
    const feed = feedOf(fetcher);
    const kids = [{ name: "Helena", feed }];
    const homework = new UntisModule(kids, allFonts, { ...timing, homeworkSeconds: 10 }, ["homework"], "untis-homework");
    const exams = new UntisModule(kids, allFonts, timing, ["exams"], "untis-exams");
    await homework.start();
    await exams.start();
    expect(fetcher).toHaveBeenCalledOnce();
    expect(homework.name).toBe("untis-homework");

    // homework only: no week grid, no exams
    let t = texts(homework);
    expect(t).toContain("Hausaufgaben 1-2/2");
    expect(t).not.toContain("Mo");
    expect(texts(exams)).toContain("1 Arbeiten");

    // hidden for a minute by a rotation: the page did not run out meanwhile
    at("2026-12-12T10:00:05");
    texts(homework);
    at("2026-12-12T10:01:05");
    expect(texts(homework)).toContain("Hausaufgaben 1-2/2");

    // the feed keeps running until the last module stopped
    homework.stop();
    homework.stop(); // balanced: a second stop changes nothing
    exams.stop();
  });

  it("shows a hint before the first success", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    at("2026-12-11T08:10");
    const fetcher = vi.fn().mockRejectedValue(new Error("offline"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const m = new UntisModule([{ name: "Helena", feed: feedOf(fetcher) }], allFonts, timing);
    await m.start();
    m.stop();
    expect(fetcher).toHaveBeenCalledOnce();
    expect(texts(m)).toContain("Untis nicht erreichbar");
    errors.mockRestore();
  });
});

describe("homework and exam parsing", () => {
  it("keeps open homework due from today, with the lesson's subject", () => {
    const hw = homeworkFromResponse(
      {
        lessons: [{ id: 1, subject: "Ku" }, { id: 2, subject: "Ph" }],
        homeworks: [
          { id: 1, lessonId: 1, dueDate: 20261217, text: "Bild\n fertig malen", completed: false },
          { id: 2, lessonId: 2, dueDate: 20261210, text: "alt", completed: false },
          { id: 3, lessonId: 2, dueDate: 20261212, text: "erledigt", completed: true },
          { id: 4, lessonId: 2, dueDate: 20261211, text: "heute", completed: false },
        ],
      },
      new Date(2026, 11, 11)
    );
    expect(hw.map((h) => [h.subject, h.text])).toEqual([
      ["Ph", "heute"],
      ["Ku", "Bild fertig malen"],
    ]);
  });

  it("reads mobile and web exams as local times and marks their lessons", () => {
    const intern = examsFromIntern([
      { startDateTime: "2026-12-14T08:00Z", endDateTime: "2026-12-14T09:25Z", name: "De", examType: "Klassenarbeit", text: "Ballade" },
    ]);
    expect(intern[0]).toMatchObject({ subject: "De", kind: "KA", text: "Ballade" });
    expect(intern[0].start.getHours()).toBe(8);
    const rest = examsFromRest([
      { examDate: 20261215, startTime: 945, endTime: 1030, subject: "Ma", examType: "Lernerfolgskontrolle", text: "" , name: "Brüche" },
    ]);
    expect(rest[0]).toMatchObject({ subject: "Ma", kind: "LEK", text: "Brüche" });
    expect(examKind("Präsentation")).toBe("Präsent");

    const lessons = [lesson("2026-12-14T08:00", "2026-12-14T09:25", "De"), lesson("2026-12-14T09:45", "2026-12-14T11:10", "Sp")];
    markExamLessons(lessons, intern);
    expect(lessons.map((l) => l.exam)).toEqual(["KA", undefined]);
  });
});
describe("UntisClient", () => {
  const account = {
    name: "Helena",
    server: "https://nessa.webuntis.com",
    school: "gym",
    user: "helena",
    password: "pw",
  };

  it("logs in, fetches the own timetable and logs out", async () => {
    const calls: any[] = [];
    const http: any = {
      post: vi.fn(async (_url: string, body: any, config: any) => {
        calls.push({ method: body.method, params: body.params, cookie: config?.headers?.Cookie });
        if (body.method === "authenticate") {
          return { data: { result: { sessionId: "S1", personId: 42, personType: 5 } } };
        }
        if (body.method === "getTimetable") {
          return { data: { result: [{ date: 20261211, startTime: 800, endTime: 845, su: [{ name: "De" }] }] } };
        }
        return { data: { result: null } };
      }),
    };
    const client = new UntisClient(account, http);
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const data = await client.fetchAll(new Date(2026, 11, 11));
    errors.mockRestore();
    expect(data.lessons.map((l) => l.subject)).toEqual(["De"]);
    expect(calls.map((c) => c.method)).toEqual(["authenticate", "getTimetable", "logout"]);
    expect(calls[1].params.options.element).toEqual({ id: 42, type: 5 });
    expect(calls[1].params.options.startDate).toBe(20261207); // the week's Monday
    expect(calls[1].cookie).toContain("JSESSIONID=S1");
  });

  it("uses the configured student id for parent accounts and logs out after errors", async () => {
    const methods: string[] = [];
    const http: any = {
      post: vi.fn(async (_url: string, body: any) => {
        methods.push(body.method);
        if (body.method === "authenticate") {
          return { data: { result: { sessionId: "S1", personId: 7, personType: 12 } } };
        }
        if (body.method === "getTimetable") {
          expect(body.params.options.element).toEqual({ id: 99, type: 5 });
          return { data: { error: { message: "no right" } } };
        }
        return { data: { result: null } };
      }),
    };
    const client = new UntisClient({ ...account, studentId: 99 }, http);
    await expect(client.fetchAll(new Date())).rejects.toThrow("no right");
    expect(methods).toEqual(["authenticate", "getTimetable", "logout"]);
  });

  it("picks the child of a parent login made with the app secret", async () => {
    const posts: any[] = [];
    const http: any = {
      post: vi.fn(async (url: string, body: any) => {
        posts.push({ url, body });
        if (body.method === "getUserData2017") {
          expect(body.params[0].auth.otp).toMatch(/^\d{6}$/);
          return { data: { result: {} }, headers: { "set-cookie": ["JSESSIONID=S9; Path=/WebUntis"] } };
        }
        if (body.method === "getTimetable") {
          return { data: { result: [{ date: 20261214, startTime: 800, endTime: 925, su: [{ name: "De" }] }] } };
        }
        if (body.method === "getExams2017") {
          return {
            data: {
              result: {
                exams: [{ startDateTime: "2026-12-14T08:00Z", endDateTime: "2026-12-14T09:25Z", name: "De", examType: "Klassenarbeit", text: "Ballade" }],
              },
            },
          };
        }
        return { data: { result: null } };
      }),
      get: vi.fn(async (url: string) =>
        url.includes("homeworks")
          ? { data: { data: { lessons: [{ id: 5, subject: "Ku" }], homeworks: [{ lessonId: 5, dueDate: 20261217, text: "Bild", completed: false }] } } }
          : { data: { data: { loginServiceConfig: { user: { personId: 16, persons: [{ id: 12, type: 5, displayName: "Muster Helena" }] } } } } }
      ),
    };
    const client = new UntisClient({ ...account, password: undefined, secret: "GEZDGNBV" }, http);
    const data = await client.fetchAll(new Date(2026, 11, 11));
    const timetable = posts.find((p) => p.body.method === "getTimetable");
    expect(timetable.body.params.options.element).toEqual({ id: 12, type: 5 });
    // exams through the mobile API for the child, homework via the web API
    const exams = posts.find((p) => p.body.method === "getExams2017");
    expect(exams.body.params[0]).toMatchObject({ id: 12, type: "STUDENT", startDate: "2026-12-11" });
    expect(data.exams?.[0]).toMatchObject({ kind: "KA", subject: "De" });
    expect(data.homework?.map((h) => h.subject)).toEqual(["Ku"]);
    expect(data.lessons[0].exam).toBe("KA");
  });
});
