import * as fs from "fs";
import * as path from "path";

/**
 * The custom HUD store (issue #58): the write side of data/huds.json.
 * The web UI talks to it through the REST API, the display child reads
 * the same file at activation. Deliberately no database - the data is
 * tiny and human-readable JSON is the backup (tasks-store pattern).
 *
 * The file lives in the deploy-excluded data/ directory: it is mutated
 * at runtime on the Pi, so a deploy must never overwrite it. A corrupt
 * file is NEVER wiped (that would destroy the HUDs on a transient
 * write error) - read() throws and the callers report the error; the
 * display side falls back to the built-in hud on its own (ADR-0001).
 *
 * Writes are atomic (temp file + rename): the display child may read
 * concurrently and must never see a torn file.
 */

/** One rotation slot: a module name plus its own duration in seconds. */
export interface HudModuleEntry {
  module: string;
  seconds: number;
}

/** The HUD's footer - the three kinds the display dispatcher knows (#57). */
export type HudFooter =
  | { kind: "kids" }
  | { kind: "feed"; url: string }
  | { kind: "status"; sources: string[] };

/** A custom HUD as the API exchanges it (the file also keeps its id). */
export interface HudInput {
  name: string;
  modules: HudModuleEntry[];
  footer?: HudFooter;
}

export interface HudEntry extends HudInput {
  id: string;
}

export interface HudsData {
  /** The startup route (wins over START_SERVICE); undefined = env decides. */
  startup?: string;
  huds: HudEntry[];
}

/** The rotatable module catalog (#58): every built-in route except the
 * full-panel ones (draw, video, screensaver) and the hud itself. */
export const HUD_MODULES = [
  "weather",
  "weatherweek",
  "calendar",
  "bvg",
  // #110: the ride to Spittelmarkt
  "commute",
  "fluidd",
  "spotify",
  "washing",
  "unifi",
  "unifidetail",
  "soccer",
  // #102: the live matchday per league, single pages for custom HUDs
  "soccer-bl1",
  "soccer-bl2",
  // #78: table and top scorers per league, single pages for custom HUDs
  "soccer-table-bl1",
  "soccer-table-bl2",
  "soccer-scorers-bl1",
  "soccer-scorers-bl2",
  "school",
  "untis",
  "untis-plan",
  "untis-homework",
  "untis-exams",
  "newsticker",
  "kidsnews",
  "wordoftheday",
  "tasks",
  "imageslider",
  "pixelgifs",
  "watchfaces",
  "schimpfolino",
  "jokeoftheday",
  "status",
];

const SECONDS_MIN = 2;
const SECONDS_MAX = 60;
const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A validation problem: the message is the API's 400 body. */
export class ValidationError extends Error {}

/** URL-safe German slug: "Mein Wochenende!" -> "mein-wochenende". */
export function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "hud";
}

export class HudsStore {
  constructor(private filePath: string) {}

  /** The whole file; throws on a corrupt file (never wipes it). */
  read(): HudsData {
    let raw: string;
    try {
      raw = fs.readFileSync(this.filePath, "utf8");
    } catch {
      return { huds: [] }; // no file yet: no HUDs, no startup
    }
    const data = JSON.parse(raw); // a corrupt file throws - the caller reports it
    const huds: HudEntry[] = Array.isArray(data?.huds)
      ? data.huds.filter((hud: any) => typeof hud?.id === "string")
      : [];
    return {
      startup: typeof data?.startup === "string" && data.startup ? data.startup : undefined,
      huds,
    };
  }

  /**
   * The startup route for the boot: only when the file is readable AND
   * names an existing HUD (hud/<id>) or a known static route - the
   * webserver validates, the boot must never crash on bad data.
   */
  startupRoute(knownRoutes: string[]): string | undefined {
    let startup: string | undefined;
    try {
      startup = this.read().startup;
    } catch {
      return undefined; // corrupt file: START_SERVICE decides
    }
    return startup && knownRoutes.includes(startup) ? startup : undefined;
  }

  list(): HudEntry[] {
    return this.read().huds;
  }

  find(id: string): HudEntry | undefined {
    return this.read().huds.find((hud) => hud.id === id);
  }

  /** Creates a HUD with a fresh, unique slug derived from its name. */
  create(input: HudInput): HudEntry {
    const valid = validate(input);
    const data = this.read();
    const base = slugify(valid.name);
    let id = base;
    let counter = 2;
    while (data.huds.some((hud) => hud.id === id)) {
      id = `${base}-${counter++}`;
    }
    const entry: HudEntry = { id, ...valid };
    this.write({ ...data, huds: [...data.huds, entry] });
    return entry;
  }

  update(id: string, input: HudInput): HudEntry {
    const valid = validate(input);
    const data = this.read();
    const index = data.huds.findIndex((hud) => hud.id === id);
    if (index === -1) {
      throw new ValidationError(`unknown hud: ${id}`);
    }
    const entry: HudEntry = { id, ...valid };
    const huds = [...data.huds];
    huds[index] = entry;
    this.write({ ...data, huds });
    return entry;
  }

  remove(id: string): void {
    const data = this.read();
    if (!data.huds.some((hud) => hud.id === id)) {
      throw new ValidationError(`unknown hud: ${id}`);
    }
    const huds = data.huds.filter((hud) => hud.id !== id);
    // a startup pointing at the deleted hud would dangle: clear it
    const startup = data.startup === `hud/${id}` ? undefined : data.startup;
    this.write({ huds, startup });
  }

  /** Sets (or clears) the startup route; the caller validates the value. */
  setStartup(route: string | undefined): void {
    const data = this.read();
    this.write({ ...data, startup: route || undefined });
  }

  /** Atomic write: temp file + rename, a concurrent reader never sees a torn file. */
  private write(data: HudsData): void {
    const payload = JSON.stringify(data, null, 2) + "\n";
    const temp = `${this.filePath}.tmp`;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(temp, payload, "utf8");
    fs.renameSync(temp, this.filePath);
  }
}

/** `commute/<person>` (#110): whether the person still has a destination
 * is the display's business - a HUD slot without one is skipped there. */
export function isCommuteRoute(module: unknown): boolean {
  return typeof module === "string" && /^commute\/[\p{L}\d-]+$/u.test(module);
}

/** Normalizes and validates the API payload; throws ValidationError with a 400-ready message. */
function validate(input: HudInput): HudInput {
  if (!input || typeof input !== "object") {
    throw new ValidationError("invalid hud payload");
  }
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name) {
    throw new ValidationError("a hud needs a name");
  }
  if (!Array.isArray(input.modules) || !input.modules.length) {
    throw new ValidationError("a hud needs at least one module");
  }
  const modules: HudModuleEntry[] = [];
  for (const slot of input.modules) {
    // a family member's commute view (#110) is a dynamic module name
    if (!HUD_MODULES.includes(slot?.module) && !isCommuteRoute(slot?.module)) {
      throw new ValidationError(`unknown module: ${slot?.module}`);
    }
    const seconds = typeof slot.seconds === "number" ? Math.round(slot.seconds) : NaN;
    if (!isFinite(seconds) || seconds < SECONDS_MIN || seconds > SECONDS_MAX) {
      throw new ValidationError(`seconds for ${slot.module} must be ${SECONDS_MIN}-${SECONDS_MAX}`);
    }
    modules.push({ module: slot.module, seconds });
  }
  return { name, modules, footer: validateFooter(input.footer) };
}

function validateFooter(footer: any): HudFooter | undefined {
  if (!footer) {
    return undefined;
  }
  switch (footer.kind) {
    case "kids":
      return { kind: "kids" };
    case "feed":
      if (typeof footer.url !== "string" || !/^https?:\/\//.test(footer.url)) {
        throw new ValidationError("a feed footer needs an http(s) url");
      }
      return { kind: "feed", url: footer.url };
    case "status": {
      const sources = Array.isArray(footer.sources)
        ? footer.sources.filter(
            (source: unknown) =>
              source === "fluidd" || source === "washing" || source === "unifi" || source === "team"
          )
        : [];
      if (!sources.length) {
        throw new ValidationError("a status footer needs fluidd, washing, unifi and/or team");
      }
      return { kind: "status", sources };
    }
    default:
      throw new ValidationError("footer kind must be kids, feed or status");
  }
}

/** Whether an id is a valid URL-safe slug (used by the API for PUT paths). */
export function isValidHudId(id: string): boolean {
  return ID_PATTERN.test(id);
}
