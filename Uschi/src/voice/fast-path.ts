/**
 * Fast path (#2): "Uschi starte <Service>" is matched locally and
 * deterministically - no LLM call, so it works offline too. Everything
 * the fast path does not recognise goes to the LLM.
 */

/** Spoken German names for the frontend routes (the SERVICES map keys). */
export const SPOKEN_ROUTES: Record<string, string> = {
  wetter: "hud",
  hud: "hud",
  übersicht: "hud",
  schule: "hudschool",
  "schul hud": "hudschool",
  schulhud: "hudschool",
  stundenplan: "untis",
  untis: "untis",
  fußball: "soccer",
  fussball: "soccer",
  bundesliga: "soccer",
  bvg: "bvg",
  bahn: "bvg",
  abfahrten: "bvg",
  drucker: "fluidd",
  "3d drucker": "fluidd",
  musik: "spotify",
  spotify: "spotify",
  waschmaschine: "washing",
  netzwerk: "unifi",
  lavalampe: "lava",
  lava: "lava",
  lagerfeuer: "campfire",
  feuer: "campfire",
  kaminfeuer: "campfire",
  nachrichten: "newsticker",
  news: "newsticker",
  kindernachrichten: "kidsnews",
  "wort des tages": "wordoftheday",
  aufgaben: "tasks",
  todos: "tasks",
  "todo liste": "tasks",
  bilder: "imageslider",
  fotos: "imageslider",
  gifs: "pixelgifs",
  uhr: "watchfaces",
  wochenwetter: "weatherweek",
  status: "status",
  video: "video",
  bildschirmschoner: "screensaver",
  schimpfolino: "schimpfolino",
  witz: "jokeoftheday",
  "witz des tages": "jokeoftheday",
  malen: "draw",
  zeichnen: "draw",
};

export interface FastPathMatch {
  /** the frontend route, e.g. "hud" or "off" */
  route: string;
  /** what Uschi says back */
  reply: string;
}

/** Lowercase, punctuation to spaces, single spaces - "Uschi, starte Wetter!" -> "uschi starte wetter". */
export function normalizeUtterance(text: string): string {
  return text
    .toLowerCase()
    .replace(/[-–]/g, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const START = /^(?:hey |hallo )?(?:uschi )?(?:bitte )?(?:starte|start|starten|zeig|zeige|öffne|mach|wechsel|wechsle|schalte)(?: mir| mal| bitte| uns)*(?: (?:zu|zum|zur|auf|in))?(?: (?:den|die|das|dem|der|ein|eine|einen))? (.+?)(?: (?:an|ein|bitte|mal|auf))*$/;
const OFF = /^(?:uschi )?(?:bitte )?(?:schalte|mach)(?: (?:dich|das display|den bildschirm|alles))? aus(?: bitte)?$/;

/**
 * The fast-path command in an utterance, or null when the LLM has to
 * decide. Only routes the caller knows count (knownRoutes = SERVICES keys).
 */
export function matchFastPath(text: string, knownRoutes: string[]): FastPathMatch | null {
  const utterance = normalizeUtterance(text);
  if (OFF.test(utterance)) {
    return { route: "off", reply: "Okay, ich mache das Display aus." };
  }
  const match = utterance.match(START);
  if (!match) {
    return null;
  }
  const target = match[1].trim();
  const route = SPOKEN_ROUTES[target] ?? (knownRoutes.includes(target) ? target : undefined);
  if (!route || !knownRoutes.includes(route)) {
    return null;
  }
  return { route, reply: `Okay, ich starte ${capitalize(target)}.` };
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
