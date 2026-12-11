import axios, { type AxiosInstance } from "axios";
import { createHmac } from "crypto";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";

/**
 * Untis (issue #26): the kids' school data live from WebUntis, the
 * dynamic counterpart of the static display/data/lesson-plans.json of
 * the School module. Per kid: the week as a grid (start times left,
 * Mon-Fri columns, like the School module) - cancelled lessons red and
 * struck through, substitutions orange, exams purple, the running
 * lesson yellow; then every open homework on its own page (due date,
 * subject, whole text) and the announced exams (Klassenarbeiten, LEKs).
 *
 * Data source: the WebUntis JSON-RPC API (jsonrpc.do). Login either
 * with the user's password (`authenticate`) or with the app secret from
 * the Untis app ("Profil -> Freigaben"), which generates a TOTP like
 * the mobile app does. Every fetch is login -> getTimetable -> logout
 * (Untis asks clients to free sessions right away); a failed fetch
 * keeps the last lessons and the next interval retries (guard pattern
 * of weather.ts / calendar.ts). Credentials only ever come from the
 * .env on the Pi.
 */

/** One kid's WebUntis login, read from the env. */
export interface UntisAccount {
  /** Shown on the panel. */
  name: string;
  /** Base URL, e.g. https://nessa.webuntis.com */
  server: string;
  /** The school's login name (the "school" query parameter). */
  school: string;
  user: string;
  password?: string;
  /** App secret (base32) - wins over the password when both are set. */
  secret?: string;
  /**
   * Optional student element id. A parent login picks its child on
   * its own (the only child, or the one matching the name); this
   * overrides that choice.
   */
  studentId?: number;
}

export interface UntisLesson {
  start: Date;
  end: Date;
  subject: string;
  room: string;
  teacher: string;
  cancelled: boolean;
  /** Substitution, room or teacher change ("irregular" in Untis). */
  changed: boolean;
  /** Set when an exam falls into this lesson: its short kind (KA, LEK). */
  exam?: string;
}

/** Timetable range: this week and the next (the grid shows one week). */
const TIMETABLE_DAYS = 14;
const UPDATE_MS = 15 * 60 * 1000;
/** Element type "student" in the Untis API. */
const STUDENT_TYPE = 5;

// panel colors: the School module's crimson for names, the house blue
const NAME_COLOR = 0xb60040;
const TIME_COLOR = 0x0a8fd6;
const TEXT_COLOR = 0xffffff;
const NOW_COLOR = 0xffd200;
const CHANGED_COLOR = 0xff8c00;
const CANCELLED_COLOR = 0xd0203a;
const DIM_COLOR = 0x8a8a8a;

// ---------------------------------------------------------------------
// configuration

function envKey(name: string): string {
  return name
    .toUpperCase()
    .replace(/Ä/g, "AE")
    .replace(/Ö/g, "OE")
    .replace(/Ü/g, "UE")
    .replace(/ß/g, "SS")
    .replace(/[^A-Z0-9]/g, "_");
}

export function normalizeServer(server: string): string {
  const trimmed = server.trim().replace(/\/+$/, "").replace(/\/WebUntis.*$/i, "");
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

/**
 * The Untis accounts from the env. Two shapes:
 *
 * - several kids: UNTIS_KIDS="Helena Mathilda", then per kid
 *   UNTIS_HELENA_USER, UNTIS_HELENA_PASSWORD or UNTIS_HELENA_SECRET,
 *   optional UNTIS_HELENA_SERVER / _SCHOOL / _STUDENT_ID; server and
 *   school fall back to the shared UNTIS_SERVER / UNTIS_SCHOOL
 * - one login: UNTIS_SERVER, UNTIS_SCHOOL, UNTIS_USER and
 *   UNTIS_PASSWORD or UNTIS_SECRET, shown as UNTIS_NAME (default
 *   "Stundenplan")
 *
 * Incomplete kids are skipped with a warning; an empty list means the
 * module is not registered.
 */
export function untisAccountsFromEnv(
  env: Record<string, string | undefined>,
  warn: (message: string) => void = (message) => console.warn(message)
): UntisAccount[] {
  const value = (key: string) => {
    const v = env[key]?.trim();
    return v ? v : undefined;
  };
  const kidNames = (value("UNTIS_KIDS") ?? "").split(/[\s,]+/).filter(Boolean);
  const entries: Array<{ name: string; prefix: string }> = kidNames.length
    ? kidNames.map((name) => ({ name, prefix: `UNTIS_${envKey(name)}_` }))
    : value("UNTIS_USER")
      ? [{ name: value("UNTIS_NAME") ?? "Stundenplan", prefix: "UNTIS_" }]
      : [];

  const accounts: UntisAccount[] = [];
  for (const { name, prefix } of entries) {
    const server = value(`${prefix}SERVER`) ?? value("UNTIS_SERVER");
    const school = value(`${prefix}SCHOOL`) ?? value("UNTIS_SCHOOL");
    const user = value(`${prefix}USER`);
    const password = value(`${prefix}PASSWORD`);
    const secret = value(`${prefix}SECRET`);
    const studentIdRaw = value(`${prefix}STUDENT_ID`);
    if (!server || !school || !user || (!password && !secret)) {
      warn(
        `[Untis] ${name}: needs ${prefix}USER, ${prefix}PASSWORD or ${prefix}SECRET plus UNTIS_SERVER/UNTIS_SCHOOL - skipped`
      );
      continue;
    }
    const studentId = studentIdRaw ? Number(studentIdRaw) : undefined;
    accounts.push({
      name,
      server: normalizeServer(server),
      school,
      user,
      password,
      secret: secret?.replace(/\s+/g, "").toUpperCase(),
      studentId: Number.isInteger(studentId) ? studentId : undefined,
    });
  }
  return accounts;
}

// ---------------------------------------------------------------------
// TOTP (RFC 6238, SHA1, 6 digits, 30 s) for the app-secret login

function base32Decode(input: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = input.toUpperCase().replace(/=+$/, "").replace(/\s+/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of clean) {
    const index = alphabet.indexOf(char);
    if (index < 0) {
      throw new Error("Untis secret is not valid base32");
    }
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function totp(secret: string, timeMs: number, digits = 6): string {
  const counter = Math.floor(timeMs / 1000 / 30);
  const message = Buffer.alloc(8);
  message.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  message.writeUInt32BE(counter >>> 0, 4);
  const hmac = createHmac("sha1", base32Decode(secret)).update(message).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    (((hmac[offset] & 0x7f) << 24) |
      (hmac[offset + 1] << 16) |
      (hmac[offset + 2] << 8) |
      hmac[offset + 3]) %
    10 ** digits;
  return String(code).padStart(digits, "0");
}

// ---------------------------------------------------------------------
// timetable parsing

export function toUntisDate(date: Date): number {
  return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
}

function fromUntis(date: number, time: number): Date {
  return new Date(
    Math.floor(date / 10000),
    Math.floor((date % 10000) / 100) - 1,
    date % 100,
    Math.floor(time / 100),
    time % 100
  );
}

type UntisElement = { id?: number; name?: string; longname?: string; orgid?: number; orgname?: string };
type UntisPeriod = {
  date: number;
  startTime: number;
  endTime: number;
  code?: string;
  su?: UntisElement[];
  ro?: UntisElement[];
  te?: UntisElement[];
  lstext?: string;
  substText?: string;
};

const names = (elements: UntisElement[] | undefined) =>
  (elements ?? [])
    .map((e) => e.name ?? "")
    .filter(Boolean)
    .join(",");

/**
 * getTimetable periods -> sorted lessons. Back-to-back periods of the
 * same subject, room and teacher (a double lesson split into two
 * Untis periods) merge into one line.
 */
export function lessonsFromTimetable(periods: UntisPeriod[]): UntisLesson[] {
  const lessons = periods
    .filter((p) => p && typeof p.date === "number")
    .map<UntisLesson>((p) => {
      const touched = [...(p.su ?? []), ...(p.ro ?? []), ...(p.te ?? [])].some(
        (e) => e.orgid !== undefined || e.orgname !== undefined
      );
      return {
        start: fromUntis(p.date, p.startTime),
        end: fromUntis(p.date, p.endTime),
        subject: names(p.su) || p.lstext || p.substText || "?",
        room: names(p.ro),
        teacher: names(p.te),
        cancelled: p.code === "cancelled",
        changed: p.code === "irregular" || touched,
      };
    })
    .sort((a, b) => a.start.getTime() - b.start.getTime() || a.subject.localeCompare(b.subject));

  const merged: UntisLesson[] = [];
  for (const lesson of lessons) {
    const last = merged[merged.length - 1];
    if (
      last &&
      last.subject === lesson.subject &&
      last.room === lesson.room &&
      last.teacher === lesson.teacher &&
      last.cancelled === lesson.cancelled &&
      last.changed === lesson.changed &&
      sameDay(last.start, lesson.start) &&
      lesson.start.getTime() >= last.end.getTime() &&
      lesson.start.getTime() - last.end.getTime() <= 10 * 60 * 1000
    ) {
      last.end = lesson.end;
      continue;
    }
    merged.push({ ...lesson });
  }
  return merged;
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
  );
}

// ---------------------------------------------------------------------
// the WebUntis client

type UntisSession = {
  sessionId: string;
  personId?: number;
  personType?: number;
  children?: Array<{ id: number; name: string }>;
};

function sessionCookie(setCookie: string[] | string | undefined): string | undefined {
  const all = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  for (const line of all) {
    const match = /JSESSIONID=([^;]+)/.exec(line);
    if (match) {
      return match[1];
    }
  }
  return undefined;
}

/**
 * One kid's WebUntis access: login, fetch the timetable range, logout.
 * The HTTP client is injectable for tests.
 */
export class UntisClient {
  private http: AxiosInstance;

  constructor(
    private readonly account: UntisAccount,
    http?: AxiosInstance
  ) {
    this.http =
      http ??
      axios.create({
        baseURL: account.server,
        timeout: 15000,
        headers: { "Content-Type": "application/json", Accept: "application/json" },
      });
  }

  private cookies(sessionId: string): string {
    const schoolname = encodeURIComponent(`_${Buffer.from(this.account.school).toString("base64")}`);
    return `JSESSIONID=${sessionId}; schoolname=${schoolname}`;
  }

  private async rpc(method: string, params: unknown, sessionId?: string): Promise<any> {
    const response = await this.http.post(
      "/WebUntis/jsonrpc.do",
      { id: "uschi", method, params, jsonrpc: "2.0" },
      {
        params: { school: this.account.school },
        headers: sessionId ? { Cookie: this.cookies(sessionId) } : undefined,
      }
    );
    const data = response.data;
    if (data?.error) {
      throw new Error(`${method}: ${data.error.message ?? JSON.stringify(data.error)}`);
    }
    if (data?.result === undefined) {
      throw new Error(`${method}: no result`);
    }
    return data.result;
  }

  /** Login: session id, the own person and (parent logins) the children. */
  private async login(): Promise<UntisSession> {
    if (this.account.secret) {
      return this.secretLogin(this.account.secret);
    }
    const result = await this.rpc("authenticate", {
      user: this.account.user,
      password: this.account.password,
      client: "uschi",
    });
    if (!result?.sessionId) {
      throw new Error("authenticate: no session id");
    }
    return { sessionId: result.sessionId, personId: result.personId, personType: result.personType };
  }

  /** App-secret login, the way the Untis mobile app does it. */
  private async secretLogin(secret: string) {
    const now = Date.now();
    const response = await this.http.post(
      "/WebUntis/jsonrpc_intern.do",
      {
        id: "uschi",
        method: "getUserData2017",
        params: [{ auth: { clientTime: now, user: this.account.user, otp: totp(secret, now) } }],
        jsonrpc: "2.0",
      },
      { params: { m: "getUserData2017", school: this.account.school, v: "i2.2" } }
    );
    if (response.data?.error) {
      throw new Error(`secret login: ${response.data.error.message ?? "failed"}`);
    }
    const sessionId = sessionCookie(response.headers?.["set-cookie"]);
    if (!sessionId) {
      throw new Error("secret login: no session cookie");
    }
    const config = await this.http.get("/WebUntis/api/app/config", {
      headers: { Cookie: this.cookies(sessionId) },
    });
    const user = config.data?.data?.loginServiceConfig?.user;
    const persons: any[] = user?.persons ?? [];
    const own = persons.find((p) => p.id === user?.personId);
    // a parent (legal guardian) login lists its children as persons
    const children = persons
      .filter((p) => p.type === STUDENT_TYPE && p.id !== user?.personId)
      .map((p) => ({ id: p.id as number, name: String(p.displayName ?? "") }));
    return { sessionId, personId: user?.personId, personType: own?.type, children };
  }

  /**
   * Whose timetable: the configured student id, else the own person
   * when it is a student, else the parent login's child - the only one,
   * or the one whose name contains the kid's name.
   */
  private element(session: UntisSession): { id: number; type: number } {
    if (this.account.studentId) {
      return { id: this.account.studentId, type: STUDENT_TYPE };
    }
    if (session.personId && (session.personType === undefined || session.personType === STUDENT_TYPE) && !session.children?.length) {
      return { id: session.personId, type: session.personType ?? STUDENT_TYPE };
    }
    const children = session.children ?? [];
    const wanted = this.account.name.toLowerCase();
    const child =
      children.length === 1
        ? children[0]
        : children.find((c) => c.name.toLowerCase().split(/[\s,]+/).includes(wanted));
    if (child) {
      return { id: child.id, type: STUDENT_TYPE };
    }
    if (session.personId && session.personType !== undefined) {
      return { id: session.personId, type: session.personType };
    }
    throw new Error(
      `no timetable person for ${this.account.name} - set UNTIS_<KID>_STUDENT_ID`
    );
  }

  private async intern(method: string, params: Record<string, unknown>, sessionId: string): Promise<any> {
    const secret = this.account.secret as string;
    const now = Date.now();
    const response = await this.http.post(
      "/WebUntis/jsonrpc_intern.do",
      {
        id: "uschi",
        method,
        params: [{ ...params, auth: { clientTime: now, user: this.account.user, otp: totp(secret, now) } }],
        jsonrpc: "2.0",
      },
      {
        params: { m: method, school: this.account.school, v: "i2.2" },
        headers: { Cookie: this.cookies(sessionId) },
      }
    );
    if (response.data?.error) {
      throw new Error(`${method}: ${response.data.error.message ?? "failed"}`);
    }
    return response.data?.result;
  }

  private async fetchHomework(sessionId: string, from: Date, to: Date): Promise<UntisHomework[]> {
    const response = await this.http.get("/WebUntis/api/homeworks/lessons", {
      params: { startDate: toUntisDate(addDays(from, -21)), endDate: toUntisDate(to) },
      headers: { Cookie: this.cookies(sessionId) },
    });
    if (!response.data?.data) {
      throw new Error(`homeworks: unexpected answer`);
    }
    return homeworkFromResponse(response.data.data, from);
  }

  private async fetchExams(sessionId: string, studentId: number, from: Date, to: Date): Promise<UntisExam[]> {
    if (this.account.secret) {
      // the mobile app's call - the web endpoint answers parents with 403
      const result = await this.intern(
        "getExams2017",
        { id: studentId, type: "STUDENT", startDate: isoDate(from), endDate: isoDate(to) },
        sessionId
      );
      return examsFromIntern(result?.exams ?? []);
    }
    const response = await this.http.get("/WebUntis/api/exams", {
      params: {
        startDate: toUntisDate(from),
        endDate: toUntisDate(to),
        studentId,
        klasseId: -1,
        withGrades: false,
      },
      headers: { Cookie: this.cookies(sessionId) },
    });
    return examsFromRest(response.data?.data?.exams ?? []);
  }

  /**
   * One login for everything: the timetable (required - its failure
   * fails the update), homework and exams (each guarded on its own:
   * when one is not available the other data still arrives).
   */
  async fetchAll(from: Date): Promise<UntisData> {
    const session = await this.login();
    try {
      const element = this.element(session);
      const periods = await this.rpc(
        "getTimetable",
        {
          options: {
            element,
            startDate: toUntisDate(weekStart(from)),
            endDate: toUntisDate(addDays(weekStart(from), TIMETABLE_DAYS - 1)),
            showSubstText: true,
            showLsText: true,
            subjectFields: ["name", "longname"],
            roomFields: ["name"],
            teacherFields: ["name"],
          },
        },
        session.sessionId
      );
      const lessons = lessonsFromTimetable(Array.isArray(periods) ? periods : []);
      const homework = await this.fetchHomework(session.sessionId, from, addDays(from, HOMEWORK_DAYS)).catch(
        (error) => {
          console.error(`[Untis] homework for ${this.account.name} unavailable:`, error?.message ?? error);
          return undefined;
        }
      );
      const exams = await this.fetchExams(session.sessionId, element.id, from, addDays(from, EXAM_DAYS)).catch(
        (error) => {
          console.error(`[Untis] exams for ${this.account.name} unavailable:`, error?.message ?? error);
          return undefined;
        }
      );
      if (exams) {
        markExamLessons(lessons, exams);
      }
      return { lessons, homework, exams };
    } finally {
      // free the session right away; a failing logout changes nothing
      await this.rpc("logout", {}, session.sessionId).catch(() => undefined);
    }
  }
}

// ---------------------------------------------------------------------
// homework and exams

export interface UntisHomework {
  due: Date;
  subject: string;
  text: string;
}

export interface UntisExam {
  start: Date;
  end: Date;
  subject: string;
  /** Short kind: KA (Klassenarbeit), LEK (Lernerfolgskontrolle), ... */
  kind: string;
  text: string;
}

export interface UntisData {
  lessons: UntisLesson[];
  /** undefined: not available (fetch failed or no right). */
  homework?: UntisHomework[];
  exams?: UntisExam[];
}

/** Homework window: due within the next weeks. */
const HOMEWORK_DAYS = 28;
/** Exams are announced weeks ahead. */
const EXAM_DAYS = 56;

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** Monday of the date's week (local midnight). */
export function weekStart(date: Date): Date {
  return addDays(date, -((date.getDay() + 6) % 7));
}

function isoDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function untisDay(date: number): Date {
  return fromUntis(date, 0);
}

const oneLine = (text: unknown) => String(text ?? "").replace(/\s+/g, " ").trim();

/** Open homework (not completed, due today or later), soonest first. */
export function homeworkFromResponse(data: any, today: Date): UntisHomework[] {
  const subjects = new Map<number, string>(
    (data?.lessons ?? []).map((l: any) => [l.id, String(l.subject ?? "")])
  );
  const todayKey = toUntisDate(today);
  return (data?.homeworks ?? [])
    .filter((h: any) => !h.completed && typeof h.dueDate === "number" && h.dueDate >= todayKey)
    .map((h: any) => ({
      due: untisDay(h.dueDate),
      subject: subjects.get(h.lessonId) ?? "?",
      text: oneLine(h.text) || oneLine(h.remark),
    }))
    .sort((a: UntisHomework, b: UntisHomework) => a.due.getTime() - b.due.getTime());
}

export function examKind(examType: unknown): string {
  const type = oneLine(examType);
  const known: Record<string, string> = {
    klassenarbeit: "KA",
    lernerfolgskontrolle: "LEK",
    test: "Test",
    klausur: "Klausur",
  };
  return known[type.toLowerCase()] ?? (type.split(" ")[0] || "Test").slice(0, 7);
}

/** Untis writes local times with a misleading Z: "2026-12-14T08:00Z". */
function localDateTime(value: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!m) {
    return new Date(NaN);
  }
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
}

export function examsFromIntern(exams: any[]): UntisExam[] {
  return exams
    .map((e) => ({
      start: localDateTime(String(e.startDateTime ?? "")),
      end: localDateTime(String(e.endDateTime ?? "")),
      subject: oneLine(e.name) || "?",
      kind: examKind(e.examType),
      text: oneLine(e.text),
    }))
    .filter((e) => !isNaN(e.start.getTime()))
    .sort((a, b) => a.start.getTime() - b.start.getTime());
}

export function examsFromRest(exams: any[]): UntisExam[] {
  return exams
    .filter((e) => typeof e.examDate === "number")
    .map((e) => ({
      start: fromUntis(e.examDate, e.startTime ?? 0),
      end: fromUntis(e.examDate, e.endTime ?? 0),
      subject: oneLine(e.subject) || oneLine(e.name) || "?",
      kind: examKind(e.examType),
      text: oneLine(e.text) || oneLine(e.name),
    }))
    .sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** Lessons overlapping an exam carry its kind (shown in the plan). */
export function markExamLessons(lessons: UntisLesson[], exams: UntisExam[]): void {
  for (const lesson of lessons) {
    const exam = exams.find(
      (e) => e.start.getTime() < lesson.end.getTime() && lesson.start.getTime() < e.end.getTime()
    );
    if (exam) {
      lesson.exam = exam.kind;
    }
  }
}

// ---------------------------------------------------------------------
// the shared feed: one fetch per kid serves plan, homework and exams

export class UntisFeed {
  data: UntisData = { lessons: [] };
  loaded = false;
  failed = false;
  private updater: NodeJS.Timeout | null = null;
  private first: Promise<void> | null = null;
  /** Running modules on this feed: one login serves all untis modules. */
  private users = 0;

  constructor(
    private readonly kidName: string,
    private readonly fetcher: (from: Date) => Promise<UntisData>
  ) {}

  /**
   * Counted: every untis module (the combined route, the plan, the
   * homework and the exams module) starts the shared feed; the first
   * start fetches and sets the interval, the others await that fetch.
   */
  start(): Promise<void> {
    this.users++;
    if (this.updater && this.first) {
      return this.first;
    }
    this.first = this.update();
    this.updater = setInterval(() => void this.update(), UPDATE_MS);
    return this.first;
  }

  /** The interval ends when the last module stopped. */
  stop(): void {
    this.users = Math.max(0, this.users - 1);
    if (this.users > 0) {
      return;
    }
    if (this.updater) {
      clearInterval(this.updater);
      this.updater = null;
    }
    this.first = null;
  }

  private async update(): Promise<void> {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    try {
      const next = await this.fetcher(today);
      // a homework/exam call that failed this time keeps its last list
      this.data = {
        lessons: next.lessons,
        homework: next.homework ?? this.data.homework,
        exams: next.exams ?? this.data.exams,
      };
      this.loaded = true;
      this.failed = false;
    } catch (error: any) {
      this.failed = true;
      console.error(`[Untis] update for ${this.kidName} failed, keeping last data:`, error?.message ?? error);
    }
  }
}

// ---------------------------------------------------------------------
// the module

const WEEKDAYS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const EXAM_COLOR = 0xd040ff;
/** The School module's box color for the week grid. */
const GRID_COLOR = 0x075078;
const EXAMS_PER_PAGE = 3;
/** A gap between draws longer than this means: hidden by a rotation. */
const PAUSE_MS = 3000;
/** The usual content area of the 192x128 panel, before the first draw. */
const DEFAULT_AREA: DrawArea = { x: 3, y: 27, width: 186, height: 82 };

function hhmm(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function minutesOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

/** heute, morgen or "Mo 14.12.". */
export function dayLabel(day: Date, now: Date): string {
  if (sameDay(day, now)) {
    return "heute";
  }
  if (sameDay(day, addDays(now, 1))) {
    return "morgen";
  }
  return `${WEEKDAYS[day.getDay()]} ${day.getDate()}.${day.getMonth() + 1}.`;
}

/**
 * The school week the grid shows: this week while it still has a
 * lesson ahead, else the next one (from Friday afternoon on).
 */
export function displayedWeek(lessons: UntisLesson[], now: Date): Date {
  const monday = weekStart(now);
  const nextMonday = addDays(monday, 7);
  const aheadThisWeek = lessons.some(
    (l) => l.end.getTime() > now.getTime() && l.start.getTime() < nextMonday.getTime()
  );
  const weekend = now.getDay() === 0 || now.getDay() === 6;
  return aheadThisWeek && !weekend ? monday : nextMonday;
}

/**
 * The week grid: Mon-Fri columns, one row per distinct lesson start
 * time of the week. A lesson spans every row that starts inside it (a
 * 90 minute block next to two 45 minute halves covers two rows).
 */
export function weekGrid(lessons: UntisLesson[], monday: Date) {
  const friday = addDays(monday, 5);
  const week = lessons.filter(
    (l) => l.start.getTime() >= monday.getTime() && l.start.getTime() < friday.getTime()
  );
  const starts = [...new Set(week.map((l) => minutesOfDay(l.start)))].sort((a, b) => a - b);
  const cells = week.map((lesson) => {
    const day = (lesson.start.getDay() + 6) % 7;
    const from = minutesOfDay(lesson.start);
    const to = minutesOfDay(lesson.end);
    const rows = starts
      .map((start, index) => ({ start, index }))
      .filter(({ start }) => start >= from && start < to)
      .map(({ index }) => index);
    return { lesson, day, firstRow: rows[0] ?? 0, rowSpan: Math.max(1, rows.length) };
  });
  return { starts, cells };
}

/** Untis timings; the defaults leave time to read (env overrides). */
export interface UntisTiming {
  /** The week grid, per kid. */
  planSeconds: number;
  /** Per homework page (up to two entries). */
  homeworkSeconds: number;
  /** Per exams page (three exams each). */
  examsSeconds: number;
}

export const DEFAULT_UNTIS_TIMING: UntisTiming = {
  planSeconds: 20,
  homeworkSeconds: 15,
  examsSeconds: 15,
};

export function untisTimingFromEnv(env: Record<string, string | undefined>): UntisTiming {
  const seconds = (key: string, fallback: number) => {
    const value = Number(env[key]);
    return Number.isFinite(value) && value >= 2 ? value : fallback;
  };
  return {
    planSeconds: seconds("UNTIS_PLAN_SECONDS", DEFAULT_UNTIS_TIMING.planSeconds),
    homeworkSeconds: seconds("UNTIS_HOMEWORK_SECONDS", DEFAULT_UNTIS_TIMING.homeworkSeconds),
    examsSeconds: seconds("UNTIS_EXAMS_SECONDS", DEFAULT_UNTIS_TIMING.examsSeconds),
  };
}

export interface UntisKid {
  name: string;
  feed: UntisFeed;
}

export type UntisView = "plan" | "homework" | "exams";

type UntisPage =
  | { kid: UntisKid; kind: "loading" }
  | { kid: UntisKid; kind: "plan" }
  | { kid: UntisKid; kind: "homework"; indices: number[]; font: "text" | "small"; total: number }
  | { kid: UntisKid; kind: "exams"; page: number; pages: number };

/**
 * The untis route: per kid the week grid, then every open homework on
 * its own page, then the announced exams. Its own wall-clock sequence
 * instead of a fixed Rotation: the number of homework pages changes
 * with the data, and a page never gets cut short. The page list is
 * rebuilt whenever the sequence wraps around.
 */
export class UntisModule implements Module {
  readonly name: string;
  private pages: UntisPage[] = [];
  private pageIndex = 0;
  private pageStartedAt: number | null = null;
  private lastDrawAt: number | null = null;
  private started = false;

  /**
   * views: which pages this module shows - all three for the combined
   * untis route, one for untis-plan / untis-homework / untis-exams,
   * which a custom HUD can rotate on their own.
   */
  constructor(
    private readonly kids: UntisKid[],
    private readonly fonts: { titleFont: FontInstance; textFont: FontInstance; smallFont: FontInstance },
    private readonly timing: UntisTiming = DEFAULT_UNTIS_TIMING,
    private readonly views: UntisView[] = ["plan", "homework", "exams"],
    name = "untis"
  ) {
    if (!kids.length) {
      throw new Error("UntisModule needs at least one kid");
    }
    if (!views.length) {
      throw new Error("UntisModule needs at least one view");
    }
    this.name = name;
  }

  async start(): Promise<void> {
    this.pages = [];
    this.pageStartedAt = null;
    this.lastDrawAt = null;
    if (this.started) {
      return; // balanced with stop(): the shared feeds are counted
    }
    this.started = true;
    await Promise.all(this.kids.map((kid) => kid.feed.start()));
  }

  stop(): void {
    if (!this.started) {
      return;
    }
    this.started = false;
    for (const kid of this.kids) {
      kid.feed.stop();
    }
  }

  private homeworkLayout(area: DrawArea): HomeworkLayout {
    const { titleFont, textFont, smallFont } = this.fonts;
    return { textFont, smallFont, width: area.width, height: area.height - titleFont.height() - 2 };
  }

  private buildPages(now: Date, area: DrawArea): UntisPage[] {
    const pages: UntisPage[] = [];
    const show = (view: UntisView) => this.views.includes(view);
    for (const kid of this.kids) {
      if (!kid.feed.loaded) {
        // a short placeholder until the first data arrives
        pages.push({ kid, kind: "loading" });
        continue;
      }
      if (show("plan")) {
        pages.push({ kid, kind: "plan" });
      }
      if (show("homework")) {
        const homework = kid.feed.data.homework ?? [];
        const groups = homeworkPages(homework, this.homeworkLayout(area));
        // no homework still gets one page: "Keine offenen Hausaufgaben"
        for (const { indices, font } of groups.length ? groups : [{ indices: [], font: "text" as const }]) {
          pages.push({ kid, kind: "homework", indices, font, total: homework.length });
        }
      }
      if (show("exams")) {
        const exams = upcomingExams(kid.feed.data.exams ?? [], now);
        const examPages = Math.max(1, Math.ceil(exams.length / EXAMS_PER_PAGE));
        for (let page = 0; page < examPages; page++) {
          pages.push({ kid, kind: "exams", page, pages: examPages });
        }
      }
    }
    return pages;
  }

  private pageSeconds(page: UntisPage): number {
    if (page.kind === "loading") return 2;
    if (page.kind === "plan") return this.timing.planSeconds;
    if (page.kind === "homework") {
      return page.total ? this.timing.homeworkSeconds : Math.min(5, this.timing.homeworkSeconds);
    }
    return this.timing.examsSeconds;
  }

  /** The page on screen at the given wall-clock time. */
  currentPage(now: Date, area: DrawArea = DEFAULT_AREA): UntisPage {
    const nowMs = now.getTime();
    if (!this.pages.length || this.pageStartedAt === null) {
      this.pages = this.buildPages(now, area);
      this.pageIndex = 0;
      this.pageStartedAt = nowMs;
    }
    // hidden in a rotation (no draws for a while): the hidden time does
    // not count, the next slot continues on the page where it left off
    if (this.lastDrawAt !== null && nowMs - this.lastDrawAt > PAUSE_MS) {
      this.pageStartedAt += nowMs - this.lastDrawAt;
    }
    this.lastDrawAt = nowMs;
    // advance by wall clock (ADR-0002), several pages if frames were sparse
    while (nowMs - (this.pageStartedAt as number) >= this.pageSeconds(this.pages[this.pageIndex]) * 1000) {
      this.pageStartedAt = (this.pageStartedAt as number) + this.pageSeconds(this.pages[this.pageIndex]) * 1000;
      this.pageIndex++;
      if (this.pageIndex >= this.pages.length) {
        this.pages = this.buildPages(now, area);
        this.pageIndex = 0;
      }
    }
    return this.pages[this.pageIndex];
  }

  draw(renderer: Renderer, area: DrawArea): void {
    const now = new Date();
    const page = this.currentPage(now, area);
    const { titleFont, textFont } = this.fonts;
    renderer.font(titleFont);
    renderer.fgColor(NAME_COLOR);
    renderer.drawText(page.kid.name, area.x, area.y);
    renderer.font(textFont);

    const top = area.y + titleFont.height() + 1;
    const label = (text: string) => {
      renderer.font(textFont);
      renderer.fgColor(DIM_COLOR);
      renderer.drawText(
        text,
        area.x + area.width - textFont.stringWidth(text),
        area.y + titleFont.height() - textFont.height() - 2
      );
    };
    const message = (text: string) => {
      renderer.font(textFont);
      renderer.fgColor(DIM_COLOR);
      renderer.drawText(text, area.x, top + 2);
    };

    const feed = page.kid.feed;
    if (!feed.loaded || page.kind === "loading") {
      message(feed.failed ? "Untis nicht erreichbar" : "lade Untis...");
      return;
    }
    if (page.kind === "plan") {
      this.drawWeek(renderer, area, top, feed, now, label, message);
    } else if (page.kind === "homework") {
      this.drawHomework(renderer, area, top, feed, page.indices, page.font, now, label, message);
    } else {
      this.drawExams(renderer, area, top, feed, page.page, page.pages, now, label, message);
    }
  }

  private drawWeek(
    renderer: Renderer,
    area: DrawArea,
    top: number,
    feed: UntisFeed,
    now: Date,
    label: (text: string) => void,
    message: (text: string) => void
  ): void {
    const { smallFont } = this.fonts;
    const monday = displayedWeek(feed.data.lessons, now);
    const { starts, cells } = weekGrid(feed.data.lessons, monday);
    label(sameDay(monday, weekStart(now)) ? "diese Woche" : `ab ${monday.getDate()}.${monday.getMonth() + 1}.`);
    if (!starts.length) {
      message("Keine Stunden in dieser Woche");
      return;
    }

    // time column, then five day columns; a weekday header row on top
    const timeWidth = smallFont.stringWidth("00:00") + 2;
    const columnWidth = Math.floor((area.width - timeWidth) / 5);
    const headerHeight = smallFont.height() + 1;
    const gridTop = top + headerHeight;
    const rowHeight = Math.max(smallFont.height() + 1, Math.floor((area.y + area.height - gridTop) / starts.length));
    const textHeight = smallFont.height();
    const columnX = (day: number) => area.x + timeWidth + day * columnWidth;
    const todayIndex = sameDay(monday, weekStart(now)) ? (now.getDay() + 6) % 7 : -1;

    renderer.font(smallFont);
    for (let day = 0; day < 5; day++) {
      const name = WEEKDAYS[day + 1];
      renderer.fgColor(day === todayIndex ? NOW_COLOR : DIM_COLOR);
      renderer.drawText(name, columnX(day) + Math.floor((columnWidth - smallFont.stringWidth(name)) / 2), top);
    }
    starts.forEach((start, row) => {
      const time = `${String(Math.floor(start / 60)).padStart(2, "0")}:${String(start % 60).padStart(2, "0")}`;
      renderer.fgColor(TIME_COLOR);
      renderer.drawText(time, area.x, gridTop + row * rowHeight + Math.floor((rowHeight - textHeight) / 2));
    });

    for (const { lesson, day, firstRow, rowSpan } of cells) {
      if (day > 4) continue;
      const x0 = columnX(day);
      const y0 = gridTop + firstRow * rowHeight;
      const height = rowSpan * rowHeight;
      const running = lesson.start.getTime() <= now.getTime() && now.getTime() < lesson.end.getTime();
      renderer.fgColor(day === todayIndex ? TIME_COLOR : GRID_COLOR);
      renderer.drawRect(x0, y0, columnWidth, height);
      const text = clip(
        lesson.exam && !lesson.cancelled ? `${lesson.exam} ${lesson.subject}` : lesson.subject,
        smallFont,
        columnWidth - 2
      );
      renderer.fgColor(
        lesson.cancelled
          ? CANCELLED_COLOR
          : lesson.exam
            ? EXAM_COLOR
            : running
              ? NOW_COLOR
              : lesson.changed
                ? CHANGED_COLOR
                : TEXT_COLOR
      );
      const textX = x0 + Math.floor((columnWidth - smallFont.stringWidth(text)) / 2);
      const textY = y0 + Math.floor((height - textHeight) / 2);
      renderer.drawText(text, textX, textY);
      if (lesson.cancelled) {
        const strikeY = textY + Math.floor(textHeight / 2);
        renderer.drawLine(textX - 1, strikeY, textX + smallFont.stringWidth(text), strikeY);
      }
    }
  }

  /**
   * Up to two homework entries per page: due date + subject, then the
   * whole text wrapped in the page's font - never cut off.
   */
  private drawHomework(
    renderer: Renderer,
    area: DrawArea,
    top: number,
    feed: UntisFeed,
    indices: number[],
    fontKind: "text" | "small",
    now: Date,
    label: (text: string) => void,
    message: (text: string) => void
  ): void {
    const { textFont, smallFont } = this.fonts;
    const homework = feed.data.homework;
    if (!homework) {
      label("Hausaufgaben");
      message("Hausaufgaben nicht verfügbar");
      return;
    }
    const entries = indices.map((i) => homework[i]).filter(Boolean);
    if (!entries.length) {
      label("Hausaufgaben");
      message("Keine offenen Hausaufgaben");
      return;
    }
    const first = indices[0] + 1;
    const last = indices[indices.length - 1] + 1;
    label(`Hausaufgaben ${first === last ? first : `${first}-${last}`}/${homework.length}`);

    const layout = this.homeworkLayout(area);
    const font = fontKind === "small" ? smallFont : textFont;
    let y = top + 1;
    for (const entry of entries) {
      const when = `bis ${dayLabel(entry.due, now)}`;
      renderer.font(textFont);
      renderer.fgColor(
        sameDay(entry.due, now) ? CHANGED_COLOR : sameDay(entry.due, addDays(now, 1)) ? NOW_COLOR : TIME_COLOR
      );
      renderer.drawText(when, area.x, y);
      renderer.fgColor(TEXT_COLOR);
      renderer.drawText(entry.subject, area.x + textFont.stringWidth(`${when} `), y);
      y += lineStep(textFont, layout);

      renderer.font(font);
      for (const line of wrapLines(entry.text, font, area.width)) {
        if (y + font.height() > area.y + area.height) break; // physical limit only
        renderer.drawText(line, area.x, y);
        y += lineStep(font, layout);
      }
      y += HOMEWORK_GAP;
    }
  }

  /** Announced exams, three per page: when + kind/subject, then topic. */
  private drawExams(
    renderer: Renderer,
    area: DrawArea,
    top: number,
    feed: UntisFeed,
    page: number,
    pages: number,
    now: Date,
    label: (text: string) => void,
    message: (text: string) => void
  ): void {
    const { textFont } = this.fonts;
    if (!feed.data.exams) {
      label("Arbeiten & Tests");
      message("Arbeiten nicht verfügbar");
      return;
    }
    const exams = upcomingExams(feed.data.exams, now);
    if (!exams.length) {
      label("Arbeiten & Tests");
      message("Keine Arbeiten angekündigt");
      return;
    }
    const title = `${exams.length} Arbeiten`;
    label(pages > 1 ? `${title} ${page + 1}/${pages}` : title);

    const lineHeight = textFont.height() + 2;
    const right = area.x + area.width;
    exams.slice(page * EXAMS_PER_PAGE, (page + 1) * EXAMS_PER_PAGE).forEach((exam, i) => {
      const y = top + i * 2 * lineHeight;
      const when = `${dayLabel(exam.start, now)} ${hhmm(exam.start)}`;
      renderer.fgColor(exam.start.getTime() - now.getTime() < 3 * 24 * 3600 * 1000 ? NOW_COLOR : TIME_COLOR);
      renderer.drawText(when, area.x, y);
      const headX = area.x + textFont.stringWidth(`${when} `);
      renderer.fgColor(EXAM_COLOR);
      const head = exam.subject === exam.kind ? exam.kind : `${exam.kind} ${exam.subject}`;
      renderer.drawText(clip(head, textFont, right - headX), headX, y);
      renderer.fgColor(TEXT_COLOR);
      renderer.drawText(clip(exam.text, textFont, area.width - 4), area.x + 4, y + lineHeight);
    });
  }
}

export interface HomeworkPage {
  indices: number[];
  /** "text" = 5x8, "small" = 4x6 for the wrapped homework text. */
  font: "text" | "small";
}

export interface HomeworkLayout {
  textFont: FontInstance;
  smallFont: FontInstance;
  width: number;
  /** Pixel height below the name line. */
  height: number;
}

const HOMEWORK_GAP = 3;

function lineStep(font: FontInstance, layout: HomeworkLayout): number {
  return font === layout.textFont ? font.height() + 2 : font.height() + 1;
}

/** Pixel height of one entry: date + subject row, the wrapped text
 * (the last line needs only its glyph height, no spacing below). */
function homeworkHeight(entry: UntisHomework, font: FontInstance, layout: HomeworkLayout): number {
  const lines = Math.max(1, wrapLines(entry.text, font, layout.width).length);
  return lineStep(layout.textFont, layout) + (lines - 1) * lineStep(font, layout) + font.height();
}

/**
 * Packs homework into pages of two, texts always complete: two share
 * a page in the 5x8 font when both fit, else in the 4x6 font; an
 * entry that fits neither way with its neighbour gets a page alone
 * (5x8 when it fits, else 4x6).
 */
export function homeworkPages(homework: UntisHomework[], layout: HomeworkLayout): HomeworkPage[] {
  const fits = (entries: UntisHomework[], font: FontInstance) =>
    entries.reduce((sum, e) => sum + homeworkHeight(e, font, layout), 0) +
      (entries.length - 1) * HOMEWORK_GAP <=
    layout.height;
  const pages: HomeworkPage[] = [];
  let i = 0;
  while (i < homework.length) {
    const pair = homework.slice(i, i + 2);
    if (pair.length === 2 && fits(pair, layout.textFont)) {
      pages.push({ indices: [i, i + 1], font: "text" });
      i += 2;
    } else if (pair.length === 2 && fits(pair, layout.smallFont)) {
      pages.push({ indices: [i, i + 1], font: "small" });
      i += 2;
    } else {
      pages.push({ indices: [i], font: fits([homework[i]], layout.textFont) ? "text" : "small" });
      i += 1;
    }
  }
  return pages;
}

export function upcomingExams(exams: UntisExam[], now: Date): UntisExam[] {
  return exams.filter((e) => e.end.getTime() > now.getTime());
}

/** Word wrap by measured width; words wider than a line are split. */
export function wrapLines(text: string, font: FontInstance, maxWidth: number): string[] {
  const lines: string[] = [];
  let current = "";
  for (const raw of text.split(/\s+/).filter(Boolean)) {
    let word = raw;
    while (font.stringWidth(word) > maxWidth) {
      let cut = word.length - 1;
      while (cut > 1 && font.stringWidth(word.slice(0, cut)) > maxWidth) cut--;
      if (current) {
        lines.push(current);
        current = "";
      }
      lines.push(word.slice(0, cut));
      word = word.slice(cut);
    }
    const candidate = current ? `${current} ${word}` : word;
    if (font.stringWidth(candidate) <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) {
    lines.push(current);
  }
  return lines;
}

function clip(text: string, font: FontInstance, maxWidth: number): string {
  if (font.stringWidth(text) <= maxWidth) {
    return text;
  }
  let cut = text;
  while (cut.length > 1 && font.stringWidth(`${cut}…`) > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut.trimEnd()}…`;
}
