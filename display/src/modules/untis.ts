import axios, { type AxiosInstance } from "axios";
import { createHmac } from "crypto";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";

/**
 * Untis (issue #26): the kids' timetables live from WebUntis, the
 * dynamic counterpart of the static display/data/lesson-plans.json of
 * the School module. One module instance per kid shows the remaining
 * lessons of the current (or next) school day - time, subject, room,
 * teacher - with the running lesson highlighted, cancelled lessons red
 * and struck through, substitutions orange.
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
}

/** Days fetched ahead: enough to bridge weekends and short holidays. */
const LOOKAHEAD_DAYS = 7;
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

  async fetchLessons(from: Date, to: Date): Promise<UntisLesson[]> {
    const session = await this.login();
    try {
      const element = this.element(session);
      const periods = await this.rpc(
        "getTimetable",
        {
          options: {
            element,
            startDate: toUntisDate(from),
            endDate: toUntisDate(to),
            showSubstText: true,
            showLsText: true,
            subjectFields: ["name", "longname"],
            roomFields: ["name"],
            teacherFields: ["name"],
          },
        },
        session.sessionId
      );
      return lessonsFromTimetable(Array.isArray(periods) ? periods : []);
    } finally {
      // free the session right away; a failing logout changes nothing
      await this.rpc("logout", {}, session.sessionId).catch(() => undefined);
    }
  }
}

// ---------------------------------------------------------------------
// the module

const WEEKDAYS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];

function hhmm(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** The day label right of the name: heute, morgen or "Mo 14.12.". */
export function dayLabel(day: Date, now: Date): string {
  if (sameDay(day, now)) {
    return "heute";
  }
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  if (sameDay(day, tomorrow)) {
    return "morgen";
  }
  return `${WEEKDAYS[day.getDay()]} ${day.getDate()}.${day.getMonth() + 1}.`;
}

/**
 * The lessons to show: the rest of the first day that still has a
 * lesson ahead (or running). Empty when nothing is ahead.
 */
export function upcomingDay(lessons: UntisLesson[], now: Date): UntisLesson[] {
  const next = lessons.find((l) => l.end.getTime() > now.getTime());
  if (!next) {
    return [];
  }
  return lessons.filter((l) => sameDay(l.start, next.start) && l.end.getTime() > now.getTime());
}

export class UntisModule implements Module {
  readonly name = "untis";
  private lessons: UntisLesson[] = [];
  private loaded = false;
  private failed = false;
  private updater: NodeJS.Timeout | null = null;

  constructor(
    private readonly kidName: string,
    private readonly fetcher: (from: Date, to: Date) => Promise<UntisLesson[]>,
    private readonly fonts: { titleFont: FontInstance; textFont: FontInstance }
  ) {}

  async start(): Promise<void> {
    await this.update();
    // idempotent: a second start() replaces the old interval
    if (this.updater) {
      clearInterval(this.updater);
    }
    this.updater = setInterval(() => void this.update(), UPDATE_MS);
  }

  stop(): void {
    if (this.updater) {
      clearInterval(this.updater);
      this.updater = null;
    }
  }

  private async update(): Promise<void> {
    const now = new Date();
    const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + LOOKAHEAD_DAYS);
    try {
      this.lessons = await this.fetcher(from, to);
      this.loaded = true;
      this.failed = false;
    } catch (error: any) {
      this.failed = true;
      console.error(
        `[Untis] update for ${this.kidName} failed, keeping last lessons:`,
        error?.message ?? error
      );
    }
  }

  draw(renderer: Renderer, area: DrawArea): void {
    const { titleFont, textFont } = this.fonts;
    const now = new Date();
    const day = upcomingDay(this.lessons, now);

    renderer.font(titleFont);
    renderer.fgColor(NAME_COLOR);
    renderer.drawText(this.kidName, area.x, area.y);

    renderer.font(textFont);
    const titleHeight = titleFont.height();
    if (day.length) {
      const label = dayLabel(day[0].start, now);
      renderer.fgColor(DIM_COLOR);
      renderer.drawText(
        label,
        area.x + area.width - textFont.stringWidth(label),
        area.y + titleHeight - textFont.height() - 2
      );
    }

    const top = area.y + titleHeight + 1;
    const lineHeight = textFont.height() + 2;
    if (!day.length) {
      const message = !this.loaded
        ? this.failed
          ? "Untis nicht erreichbar"
          : "lade Stundenplan..."
        : "Keine Schule in Sicht";
      renderer.fgColor(DIM_COLOR);
      renderer.drawText(message, area.x, top + 2);
      return;
    }

    const maxLines = Math.max(1, Math.floor((area.y + area.height - top) / lineHeight));
    // column layout for the 5x8 font: time, subject, room, teacher
    const colSubject = area.x + textFont.stringWidth("00:00 ");
    const colRoom = colSubject + textFont.stringWidth("WWWWWW ");
    const colTeacher = colRoom + textFont.stringWidth("WWWWWWW ");
    const right = area.x + area.width;

    day.slice(0, maxLines).forEach((lesson, i) => {
      const y = top + i * lineHeight;
      const running = lesson.start.getTime() <= now.getTime() && now.getTime() < lesson.end.getTime();
      const color = lesson.cancelled
        ? CANCELLED_COLOR
        : lesson.changed
          ? CHANGED_COLOR
          : running
            ? NOW_COLOR
            : TEXT_COLOR;

      renderer.fgColor(running ? NOW_COLOR : TIME_COLOR);
      renderer.drawText(hhmm(lesson.start), area.x, y);
      renderer.fgColor(color);
      renderer.drawText(clip(lesson.subject, textFont, colRoom - colSubject - 2), colSubject, y);
      renderer.drawText(clip(lesson.room, textFont, colTeacher - colRoom - 2), colRoom, y);
      renderer.drawText(clip(lesson.teacher, textFont, right - colTeacher), colTeacher, y);
      if (lesson.cancelled) {
        const strikeY = y + Math.floor(textFont.height() / 2);
        renderer.drawLine(colSubject, strikeY, right - 1, strikeY);
      }
    });
  }
}

function clip(text: string, font: FontInstance, maxWidth: number): string {
  if (font.stringWidth(text) <= maxWidth) {
    return text;
  }
  let cut = text;
  while (cut.length > 1 && font.stringWidth(cut) > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return cut;
}
