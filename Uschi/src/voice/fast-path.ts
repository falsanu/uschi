import { normalizeUtterance } from "./normalize.js";
import { routeFor } from "./modules.js";

/**
 * Fast path (#2): "Uschi starte <Service>" is matched locally and
 * deterministically - no LLM call, so it works offline too. Everything
 * the fast path does not recognise goes to the LLM. The spoken names
 * live in modules.ts.
 */

export interface FastPathMatch {
  /** the frontend route, e.g. "hud" or "off" */
  route: string;
  /** what Uschi says back */
  reply: string;
}

const START = /^(?:hey |hallo )?(?:uschi )?(?:bitte )?(?:starte|start|starten|zeig|zeige|öffne|mach|wechsel|wechsle|schalte)(?: mir| mal| bitte| uns)*(?: (?:zu|zum|zur|auf|in))?(?: (?:den|die|das|dem|der|ein|eine|einen))? (.+?)(?: (?:an|ein|bitte|mal|auf))*$/;
const OFF = /^(?:uschi )?(?:bitte )?(?:schalte|mach)(?: (?:dich|das display|den bildschirm|alles))? aus(?: bitte)?$/;

/** just the name: "Druckstatus", "Uschi, das Wetter bitte" */
const BARE = /^(?:hey |hallo )?(?:uschi )?(?:bitte )?(?:(?:den|die|das|der) )?(.+?)(?: bitte)?$/;

/**
 * The fast-path command in an utterance, or null when the LLM has to
 * decide. Only routes the caller knows count (knownRoutes = SERVICES keys).
 */
export function matchFastPath(text: string, knownRoutes: string[]): FastPathMatch | null {
  const utterance = normalizeUtterance(text);
  if (OFF.test(utterance)) {
    return { route: "off", reply: "Okay, ich mache das Display aus." };
  }
  const target = (utterance.match(START) ?? utterance.match(BARE))?.[1].trim();
  const route = target ? routeFor(target, knownRoutes) : null;
  if (!target || !route) {
    return null;
  }
  return { route, reply: `Okay, ich starte ${capitalize(target)}.` };
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
