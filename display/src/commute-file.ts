import * as fs from "fs";

/**
 * The commute store (#110): data/commute.json on the Pi, deploy-excluded
 * like huds.json - the web UI and the apps write it through the
 * webserver, the display child reads it. This is the read side: a
 * guarded, normalizing loader (a broken file is data gone missing,
 * never a crash - ADR-0001).
 *
 * Home stays in the env (COMMUTE_FROM), only destinations live here.
 */

/** A destination found by the BVG location search. */
export interface CommuteTarget {
  type: "stop" | "address" | "poi";
  /** stop or POI id; addresses have none */
  id?: string;
  name: string;
  latitude?: number;
  longitude?: number;
}

export interface CommutePerson {
  target: CommuteTarget;
  /** rides along in the hudschool rotation */
  school: boolean;
}

export interface CommuteFile {
  /** keyed by the person's name from the tasks roster */
  people: Record<string, CommutePerson>;
  /** the destination of the free `commute` route, chosen on demand */
  onDemand?: CommuteTarget;
}

/** The route slug of a person: `commute/<slug>`. */
export function personSlug(name: string): string {
  return name.trim().toLowerCase();
}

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
  // a stop needs its id, an address or POI its coordinates
  if (type === "stop" ? !id : latitude === undefined || longitude === undefined) {
    return null;
  }
  return { type, id, name: raw.name.trim(), latitude, longitude };
}

/** Reads and normalizes the file; an empty store when missing or broken. */
export function readCommute(file: string): CommuteFile {
  let raw: any;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf-8"));
  } catch {
    return { people: {} };
  }
  const people: Record<string, CommutePerson> = {};
  for (const [name, entry] of Object.entries<any>(raw?.people ?? {})) {
    const target = normalizeTarget(entry?.target);
    if (target && name.trim()) {
      people[name] = { target, school: entry?.school === true };
    }
  }
  const onDemand = normalizeTarget(raw?.onDemand) ?? undefined;
  return { people, onDemand };
}

/** The person behind a route slug, with their name; null when unknown. */
export function findPerson(file: string, slug: string): { name: string; person: CommutePerson } | null {
  const data = readCommute(file);
  const name = Object.keys(data.people).find((n) => personSlug(n) === slug);
  return name ? { name, person: data.people[name] } : null;
}
