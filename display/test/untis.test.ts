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
  upcomingDay,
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

describe("day selection", () => {
  const lessons = [
    lesson("2026-12-11T08:00", "2026-12-11T08:45", "De"),
    lesson("2026-12-11T08:50", "2026-12-11T09:35", "Ma"),
    lesson("2026-12-14T08:00", "2026-12-14T08:45", "En"),
    lesson("2026-12-14T08:50", "2026-12-14T09:35", "Bio"),
  ];

  it("shows the rest of today, then the next school day", () => {
    expect(upcomingDay(lessons, new Date("2026-12-11T08:10")).map((l) => l.subject)).toEqual(["De", "Ma"]);
    expect(upcomingDay(lessons, new Date("2026-12-11T09:00")).map((l) => l.subject)).toEqual(["Ma"]);
    expect(upcomingDay(lessons, new Date("2026-12-11T12:00")).map((l) => l.subject)).toEqual(["En", "Bio"]);
    expect(upcomingDay(lessons, new Date("2026-12-15T12:00"))).toEqual([]);
  });

  it("labels the day", () => {
    const now = new Date("2026-12-11T12:00");
    expect(dayLabel(new Date("2026-12-11T08:00"), now)).toBe("heute");
    expect(dayLabel(new Date("2026-12-12T08:00"), now)).toBe("morgen");
    expect(dayLabel(new Date("2026-12-14T08:00"), now)).toBe("Mo 14.12.");
  });
});

const feedOf = (data: UntisData | (() => Promise<UntisData>)) =>
  new UntisFeed("Helena", typeof data === "function" ? data : async () => data);

describe("UntisModule", () => {
  it("draws name, day label and the remaining lessons, marking exams", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-11T08:10"));
    const feed = feedOf({
      lessons: [
        lesson("2026-12-11T08:00", "2026-12-11T08:45", "De", { exam: "KA" }),
        lesson("2026-12-11T08:50", "2026-12-11T09:35", "Sp", { cancelled: true }),
      ],
    });
    const m = new UntisModule("Helena", feed, fonts);
    await m.start();
    m.stop();
    const r = new MemoryRenderer(192, 128);
    m.draw(r, area);
    const texts = r.textOps.map((t) => t.text);
    expect(texts).toEqual(expect.arrayContaining(["Helena", "heute", "08:00", "KA De", "08:50", "Sp", "R1", "Mül"]));
    for (const t of r.textOps) {
      expect(t.x).toBeGreaterThanOrEqual(area.x);
      expect(t.y).toBeLessThan(area.y + area.height);
    }
  });

  it("pages through open homework, three entries per 5 s", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-11T15:00"));
    const homework = ["Ku", "Ph", "De", "Ma"].map((subject, i) => ({
      due: new Date(2026, 11, 12 + i),
      subject,
      text: `Aufgabe ${subject}`,
    }));
    const m = new UntisModule("Helena", feedOf({ lessons: [], homework }), fonts, "homework");
    await m.start();
    m.stop();
    let r = new MemoryRenderer(192, 128);
    m.draw(r, area);
    let texts = r.textOps.map((t) => t.text);
    expect(texts).toEqual(expect.arrayContaining(["4 Hausaufg. 1/2", "morgen", "Ku", "Aufgabe Ku", "De"]));
    expect(texts).not.toContain("Ma");
    for (let second = 1; second <= 5; second++) {
      vi.setSystemTime(new Date(`2026-12-11T15:00:0${second}`));
      r = new MemoryRenderer(192, 128);
      m.draw(r, area);
    }
    texts = r.textOps.map((t) => t.text);
    expect(texts).toEqual(expect.arrayContaining(["4 Hausaufg. 2/2", "Ma", "Aufgabe Ma"]));
    // a new rotation slot (gap in the draws) starts at page 1 again
    vi.setSystemTime(new Date("2026-12-11T15:01:00"));
    r = new MemoryRenderer(192, 128);
    m.draw(r, area);
    expect(r.textOps.map((t) => t.text)).toContain("4 Hausaufg. 1/2");
    for (const t of r.textOps) {
      expect(t.y).toBeLessThan(area.y + area.height);
    }
  });

  it("lists upcoming exams and says so when there are none", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-11T15:00"));
    const exams = [
      { start: new Date("2026-12-03T12:00"), end: new Date("2026-12-03T12:45"), subject: "Bi", kind: "LEK", text: "Wald" },
      { start: new Date("2026-12-14T08:00"), end: new Date("2026-12-14T09:25"), subject: "De", kind: "KA", text: "Ballade" },
    ];
    const m = new UntisModule("Helena", feedOf({ lessons: [], exams }), fonts, "exams");
    await m.start();
    m.stop();
    const r = new MemoryRenderer(192, 128);
    m.draw(r, area);
    const texts = r.textOps.map((t) => t.text);
    expect(texts).toEqual(expect.arrayContaining(["1 Arbeiten", "Mo 14.12. 08:00", "KA De", "Ballade"]));
    expect(texts).not.toContain("Wald");

    const empty = new UntisModule("Helena", feedOf({ lessons: [], exams: [] }), fonts, "exams");
    await empty.start();
    empty.stop();
    const r2 = new MemoryRenderer(192, 128);
    empty.draw(r2, area);
    expect(r2.textOps.map((t) => t.text)).toContain("Keine Arbeiten angekündigt");
  });

  it("shows a hint before the first success and fetches once for all pages", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-11T08:10"));
    const fetcher = vi.fn().mockRejectedValue(new Error("offline"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const feed = feedOf(fetcher);
    const plan = new UntisModule("Helena", feed, fonts, "plan");
    const hw = new UntisModule("Helena", feed, fonts, "homework");
    await plan.start();
    await hw.start();
    plan.stop();
    expect(fetcher).toHaveBeenCalledOnce();
    const r = new MemoryRenderer(192, 128);
    hw.draw(r, area);
    expect(r.textOps.map((t) => t.text)).toContain("Untis nicht erreichbar");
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
    expect(calls[1].params.options.startDate).toBe(20261211);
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
