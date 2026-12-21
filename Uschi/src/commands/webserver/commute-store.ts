import * as fs from "fs";
import * as path from "path";

/**
 * The commute store (#110): the write side of data/commute.json. The
 * web UI and the apps set a destination per family member and the
 * on-demand destination of the free `commute` route through the REST
 * API; the display child reads the same file (display/src/commute-file.ts).
 * Deploy-excluded like huds.json, written atomically (temp file +
 * rename) so the display never reads a torn file. A missing or broken
 * file reads as empty - destinations are cheap to enter again.
 */

export interface CommuteTarget {
  type: "stop" | "address" | "poi";
  id?: string;
  name: string;
  latitude?: number;
  longitude?: number;
}

export interface CommutePerson {
  target: CommuteTarget;
  school: boolean;
}

export interface CommuteData {
  people: Record<string, CommutePerson>;
  onDemand?: CommuteTarget;
  /** the last on-demand destinations, newest first */
  recent: CommuteTarget[];
}

export const RECENT_MAX = 5;

export class CommuteValidationError extends Error {}

/** A clean target or null (missing name, unknown type, stop without id, place without coordinates). */
export function normalizeTarget(raw: any): CommuteTarget | null {
  if (!raw || typeof raw !== "object" || typeof raw.name !== "string" || !raw.name.trim()) {
    return null;
  }
  const type = raw.type === "stop" || raw.type === "address" || raw.type === "poi" ? raw.type : null;
  if (!type) {
    return null;
  }
  const id = typeof raw.id === "string" && raw.id ? raw.id : undefined;
  const latitude = typeof raw.latitude === "number" && isFinite(raw.latitude) ? raw.latitude : undefined;
  const longitude = typeof raw.longitude === "number" && isFinite(raw.longitude) ? raw.longitude : undefined;
  if (type === "stop" ? !id : latitude === undefined || longitude === undefined) {
    return null;
  }
  const target: CommuteTarget = { type, name: raw.name.trim() };
  if (id) target.id = id;
  if (latitude !== undefined) target.latitude = latitude;
  if (longitude !== undefined) target.longitude = longitude;
  return target;
}

function sameTarget(a: CommuteTarget, b: CommuteTarget): boolean {
  return a.type === b.type && a.id === b.id && a.latitude === b.latitude && a.longitude === b.longitude;
}

/** The route slug of a person: `commute/<slug>`. */
export function personSlug(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * One BVG location (v6.bvg.transport.rest /locations) as a target;
 * null for anything the journey search cannot be asked for.
 */
export function locationToTarget(location: any): CommuteTarget | null {
  const lat = location?.location?.latitude ?? location?.latitude;
  const lon = location?.location?.longitude ?? location?.longitude;
  if (location?.type === "stop" || location?.type === "station") {
    return normalizeTarget({ type: "stop", id: location.id, name: location.name, latitude: lat, longitude: lon });
  }
  if (location?.type === "location" && location.poi) {
    return normalizeTarget({ type: "poi", id: location.id, name: location.name, latitude: lat, longitude: lon });
  }
  if (location?.type === "location" && location.address) {
    return normalizeTarget({ type: "address", name: location.address, latitude: lat, longitude: lon });
  }
  return null;
}

export class CommuteStore {
  constructor(private readonly filePath: string) {}

  read(): CommuteData {
    let raw: any;
    try {
      raw = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
    } catch {
      return { people: {}, recent: [] };
    }
    const people: Record<string, CommutePerson> = {};
    for (const [name, entry] of Object.entries<any>(raw?.people ?? {})) {
      const target = normalizeTarget(entry?.target);
      if (target && name.trim()) {
        people[name] = { target, school: entry?.school === true };
      }
    }
    const recent = (Array.isArray(raw?.recent) ? raw.recent : [])
      .map(normalizeTarget)
      .filter((t: CommuteTarget | null): t is CommuteTarget => t !== null)
      .slice(0, RECENT_MAX);
    const onDemand = normalizeTarget(raw?.onDemand) ?? undefined;
    return { people, onDemand, recent };
  }

  /** Sets a person's destination and school flag; a null target removes the person's view. */
  setPerson(name: string, target: unknown, school: unknown): CommuteData {
    const data = this.read();
    if (target === null) {
      delete data.people[name];
    } else {
      const clean = normalizeTarget(target);
      if (!clean) {
        throw new CommuteValidationError("ungültiges Ziel");
      }
      data.people[name] = { target: clean, school: school === true };
    }
    this.write(data);
    return data;
  }

  /** Chooses the on-demand destination; it stays until another is chosen (#110 Q6). */
  setOnDemand(target: unknown): CommuteData {
    const clean = normalizeTarget(target);
    if (!clean) {
      throw new CommuteValidationError("ungültiges Ziel");
    }
    const data = this.read();
    data.onDemand = clean;
    data.recent = [clean, ...data.recent.filter((t) => !sameTarget(t, clean))].slice(0, RECENT_MAX);
    this.write(data);
    return data;
  }

  /** The slug -> name map of everyone with a destination. */
  personRoutes(): Record<string, string> {
    const routes: Record<string, string> = {};
    for (const name of Object.keys(this.read().people)) {
      routes[personSlug(name)] = name;
    }
    return routes;
  }

  private write(data: CommuteData): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const temp = `${this.filePath}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(data, null, 2));
    fs.renameSync(temp, this.filePath);
  }
}
