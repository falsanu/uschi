import * as fs from "fs";
import { FooterConfig } from "./dispatcher.js";
import { STATUS_SOURCES } from "./footer-config.js";

/**
 * The custom HUD store (issue #58): data/huds.json on the Pi,
 * deploy-excluded like watchface.json - the web UI writes it, the
 * display child reads it. This file is the read side: a guarded,
 * normalizing loader (a broken file is data gone missing, never a
 * crash - ADR-0001) plus the footer mapping into the dispatcher's
 * FooterConfig.
 */

/** One rotation slot: a module name plus its own duration in seconds. */
export interface HudModuleEntry {
  module: string;
  seconds: number;
}

/** The HUD's footer - the three kinds the dispatcher knows (#57). */
export type HudFooter =
  | { kind: "kids" }
  | { kind: "feed"; url: string }
  | { kind: "status"; sources: string[] };

export interface HudEntry {
  id: string;
  name: string;
  modules: HudModuleEntry[];
  footer?: HudFooter;
}

/** The whole file: the HUDs plus the startup route (wins over START_SERVICE). */
export interface HudFile {
  startup?: string;
  huds: HudEntry[];
}

/** Seconds clamped to the agreed range (2-60, #58); the default stays 5. */
export function clampSeconds(seconds: unknown): number {
  const value = typeof seconds === "number" && isFinite(seconds) ? Math.round(seconds) : 5;
  return Math.min(60, Math.max(2, value));
}

function normalizeFooter(footer: any): HudFooter | undefined {
  switch (footer?.kind) {
    case "kids":
      return { kind: "kids" };
    case "feed":
      return typeof footer.url === "string" && footer.url ? { kind: "feed", url: footer.url } : undefined;
    case "status":
      return Array.isArray(footer.sources) && footer.sources.length
        ? {
            kind: "status",
            // every known source - unifi and team (#102) were dropped here
            sources: footer.sources.filter(
              (source: unknown) => typeof source === "string" && STATUS_SOURCES.includes(source)
            ),
          }
        : undefined;
    default:
      return undefined;
  }
}

/**
 * Reads and normalizes data/huds.json: entries without an id, module
 * slots without a name or seconds and unknown footer kinds are dropped
 * instead of failing the whole file. null when the file is missing,
 * unreadable or not a HUD file at all - the caller falls back to the
 * built-in hud (ADR-0001, #58 fallback chain).
 */
export function readHuds(file: string): HudFile | null {
  let raw: any;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf-8"));
  } catch {
    return null;
  }
  if (!raw || !Array.isArray(raw.huds)) {
    return null;
  }
  const huds: HudEntry[] = [];
  for (const hud of raw.huds) {
    if (typeof hud?.id !== "string" || !hud.id || !Array.isArray(hud.modules)) {
      continue; // a broken entry never takes the file down
    }
    const modules = hud.modules
      .filter((slot: any) => typeof slot?.module === "string" && slot.module)
      .map((slot: any) => ({ module: slot.module, seconds: clampSeconds(slot.seconds) }));
    huds.push({
      id: hud.id,
      name: typeof hud.name === "string" && hud.name ? hud.name : hud.id,
      modules,
      footer: normalizeFooter(hud.footer),
    });
  }
  return {
    startup: typeof raw.startup === "string" && raw.startup ? raw.startup : undefined,
    huds,
  };
}

/** The HUD with the given id, null when the file or the entry is missing. */
export function findHud(file: string, id: string): HudEntry | null {
  return readHuds(file)?.huds.find((hud) => hud.id === id) ?? null;
}

/** The HUD footer as the dispatcher's FooterConfig; undefined = no footer. */
export function hudFooterConfig(footer: HudFooter | undefined): FooterConfig | undefined {
  switch (footer?.kind) {
    case "kids":
      return { kind: "kids" };
    case "feed":
      return { kind: "feed", url: footer.url };
    case "status":
      return footer.sources.length ? { kind: "status", sources: footer.sources } : undefined;
    default:
      return undefined;
  }
}
