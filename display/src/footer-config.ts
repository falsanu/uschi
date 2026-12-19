import { FooterConfig } from "./dispatcher.js";

/**
 * Footer configuration per module (issue #57): one of three sources,
 * configured via env, precedence KIDSNEWS > STATUS > NEWS - kids news
 * wins over everything, the status one-liners win over the plain feed
 * (which becomes the status footer's idle fallthrough instead).
 * draw, newsticker and kidsnews never get a footer: draw owns the
 * full panel and the news modules already show headlines in their
 * content area.
 */

export const FOOTER_EXCLUDED = new Set(["draw", "newsticker", "kidsnews"]);

/** The status footer sources the display knows - env and custom HUDs. */
export const STATUS_SOURCES = ["fluidd", "washing", "unifi", "team"];

/** Parses STATUS_FOOTER_<MODULE>: a comma list, order = band order.
 * Unknown sources are dropped with a warning - a typo must not show
 * an empty footer band that looks broken. */
export function parseStatusSources(value: string): string[] {
  const sources = value
    .split(",")
    .map((source) => source.trim().toLowerCase())
    .filter(Boolean);
  const knownSources = STATUS_SOURCES;
  const known = sources.filter((source) => knownSources.includes(source));
  if (known.length !== sources.length) {
    const dropped = sources.filter((source) => !knownSources.includes(source));
    console.warn(
      `[footer] unknown STATUS_FOOTER source(s) ${dropped.join(", ")}: known are ${knownSources.join(", ")}`
    );
  }
  return known;
}

/**
 * The footer configuration for a route, evaluated fresh on every switch:
 * kids news headlines (KIDSNEWS_FOOTER_<MODULE>) win over live status
 * one-liners (STATUS_FOOTER_<MODULE>=fluidd,washing,unifi,team), which win
 * over an RSS feed (NEWS_FOOTER_<MODULE>). A configured feed under a
 * status footer becomes its idle fallthrough, not a conflict.
 */
export function footerConfigFor(
  moduleName: string,
  env: Record<string, string | undefined> = process.env
): FooterConfig | undefined {
  if (FOOTER_EXCLUDED.has(moduleName)) {
    return undefined;
  }
  const upper = moduleName.toUpperCase();
  if (env[`KIDSNEWS_FOOTER_${upper}`]) {
    for (const other of [`STATUS_FOOTER_${upper}`, `NEWS_FOOTER_${upper}`]) {
      if (env[other]) {
        console.warn(`[footer] KIDSNEWS_FOOTER_${upper} and ${other} both set: showing kids news`);
      }
    }
    return { kind: "kids" };
  }
  if (env[`STATUS_FOOTER_${upper}`]) {
    const sources = parseStatusSources(env[`STATUS_FOOTER_${upper}`] as string);
    if (sources.length) {
      return { kind: "status", sources, fallbackUrl: env[`NEWS_FOOTER_${upper}`] };
    }
    // nothing parseable: fall through to the feed, the warn already fired
  }
  const feed = env[`NEWS_FOOTER_${upper}`];
  return feed ? { kind: "feed", url: feed } : undefined;
}
