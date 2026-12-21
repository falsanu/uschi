import * as fs from "fs";
import * as path from "path";
import { Module } from "@uschi/renderer";
import { RealRenderer, RealClock, loadFont } from "@uschi/renderer/real";
import { DisplayHeader } from "./header.js";
import { SchoolModule, LessonPlan } from "./modules/school.js";
import { UntisModule, UntisClient, UntisFeed, untisAccountsFromEnv, untisTimingFromEnv, type UntisView } from "./modules/untis.js";
import { WeatherWidget, WeatherModule } from "./modules/weather.js";
import { WeatherWeekModule } from "./modules/weatherweek.js";
import { CalendarModule } from "./modules/calendar.js";
import { SoccerModule } from "./modules/soccer.js";
import { SoccerTableModule, SoccerScorersModule } from "./modules/soccerstandings.js";
import { BvgModule } from "./modules/bvg.js";
import { CommuteModule, CommuteDestination, commuteConfigFromEnv, SPITTELMARKT } from "./modules/commute.js";
import { findPerson, personSlug, readCommute } from "./commute-file.js";
import { FluiddModule, MoonrakerClient } from "./modules/fluidd.js";
import { WebcamModule, MoonrakerWebcamClient } from "./modules/webcam.js";
import { UnifiModule, UnifiProxyClient } from "./modules/unifi.js";
import { UnifiDetailModule } from "./modules/unifidetail.js";
import { AmbienceModule } from "./modules/ambience.js";
import { SpotifyModule, SpotifyApiClient } from "./modules/spotify.js";
import { WashingModule, HomeConnectApiClient } from "./modules/washing.js";
import { CustomHudModule } from "./modules/customhud.js";
import { findHud, hudFooterConfig } from "./huds.js";
import { NewstickerModule, DEFAULT_NEWS_RSS_URL } from "./modules/newsticker.js";
import { KidsNewsModule, KidsNewsService, DEFAULT_KIDSNEWS_RSS_URL } from "./modules/kidsnews.js";
import { WordOfTheDayModule, WordOfTheDayService, DEFAULT_WORD_OF_THE_DAY_URL } from "./modules/wordoftheday.js";
import { StatusModule } from "./modules/status.js";
import { FooterTickerWidget } from "./modules/footer.js";
import { TasksModule } from "./modules/tasks.js";
import { RotationModule } from "./modules/rotation.js";
import { ScreensaverModule } from "./modules/screensaver.js";
import { ImageSliderModule } from "./modules/imageslider.js";
import { PixelGifsModule } from "./modules/pixelgifs.js";
import { WatchfacesModule } from "./modules/watchfaces.js";
import { SchimpfolinoModule } from "./modules/schimpfolino.js";
import { JokeOfTheDayModule } from "./modules/jokeoftheday.js";
import { DrawModule } from "./modules/draw.js";
import { ModuleDispatcher } from "./dispatcher.js";
import { VoiceBanner } from "./banner.js";
import { footerConfigFor } from "./footer-config.js";
import { StatusFooterService, type StatusSource } from "./modules/statusfooter.js";
import { TeamLiveScore } from "./modules/livescore.js";
import { withEspnLive } from "./modules/espn.js";

/**
 * The Display: the single child process that hosts all Modules (ADR-0008).
 * Started by the host with a module argument:
 *   node display/dist/index.js --module=hud
 * The initial module only matters for a fresh spawn (boot, respawn after
 * off or a crash); every later module switch arrives as an IPC message
 * and is handled in-process by the ModuleDispatcher - no respawn.
 */

/** Per-module frame interval; the screensaver keeps its original 20ms loop. */
const FRAME_MS: Record<string, number> = {
  screensaver: 20,
  draw: 100, // responsive drawing without flooding the panel
  newsticker: 100, // smooth ticker scrolling
  kidsnews: 100, // smooth entry fades
  jokeoftheday: 100, // smooth scrolling of long jokes
  // the ambience moods (#68) pace themselves to 25 fps
  // (preferredFrameMs, AMBIENCE_FRAME_MS)
  lava: 40,
  campfire: 40,
};

/**
 * Per-module content-area padding: how much vertical space the module
 * keeps between its content and the header/footer lines. The default is
 * PADDING on both sides; pixelgifs reaches the lines exactly (its gifs
 * grow 2 px up and 3 px down compared to the standard box).
 */
const CONTENT_PADDING: Record<string, { top: number; bottom: number }> = {
  pixelgifs: { top: 1, bottom: 0 },
  // watchfaces is a full-area module like pixelgifs: the binary clock
  // needs every pixel of height for its 4 bit rows (6 px cells)
  watchfaces: { top: 1, bottom: 0 },
};

function dataDir(...parts: string[]): string {
  return path.resolve(import.meta.dirname, "..", "data", ...parts);
}

/** Logs a configured STATUS_FOOTER source without its env once; the
 * source simply stays dark (#57). */
function warnMissingFooterEnv(source: string, envName: string): undefined {
  console.warn(
    `[display] STATUS_FOOTER source ${source} configured but ${envName} is not set: source stays dark`
  );
  return undefined;
}

/**
 * The deploy-excluded data root at the repo/install root: files that
 * are mutated at runtime (tasks/todos via the webserver API). From
 * display/dist and display/src alike this resolves to <root>/data.
 */
function runtimeDataFile(name: string): string {
  return path.resolve(import.meta.dirname, "..", "..", "data", name);
}

function loadLessonPlans(): LessonPlan[] {
  const file = path.resolve(import.meta.dirname, "..", "data", "lesson-plans.json");
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(data.kids) || !data.kids.length) {
    throw new Error(`No kids in ${file}`);
  }
  return data.kids;
}

/**
 * Kids news service (issue #35): one instance per consumer - the
 * standalone module and a kids footer each build their own (lazy and
 * cached per route, ADR-0008). The translation cache is deploy-excluded,
 * it lives only on the Pi.
 */
function kidsNewsService(): KidsNewsService {
  return new KidsNewsService({
    rssUrl: process.env.KIDSNEWS_URL ?? DEFAULT_KIDSNEWS_RSS_URL,
    cacheFile: dataDir("kidsnews.json"),
  });
}

/**
 * The giphy search term for pixelgifs: the frontend-persisted query (data/
 * pixelgifs-query.json, written by the webserver) wins, then GIPHY_QUERY,
 * then the default. Guarded: a missing or broken file just falls through.
 */
function pixelGifQuery(): string {
  try {
    const query = JSON.parse(fs.readFileSync(runtimeDataFile("pixelgifs-query.json"), "utf8"))?.query;
    if (typeof query === "string" && query.trim()) {
      return query.trim();
    }
  } catch {
    // no override file: fall back to the env default
  }
  return (process.env.GIPHY_QUERY ?? "pixel art").trim() || "pixel art";
}

/**
 * The watchfaces module's face: the frontend-persisted choice (data/
 * watchface.json, written by the webserver) wins, then WATCHFACE, then
 * digital. Read per frame (the module evaluates it every second), so a
 * face switch takes effect on the next frame - no respawn needed.
 * Guarded like pixelGifQuery; the module normalizes an unknown face
 * back to digital.
 */
/**
 * The team highlighted in white on the soccer pages (#78): matched as
 * a case-insensitive part of the team name. Default Hertha; set
 * SOCCER_FAVORITE_TEAM= (empty) to switch the highlight off.
 */
function soccerFavorite(): string | undefined {
  const value = process.env.SOCCER_FAVORITE_TEAM;
  if (value === undefined) {
    return "Hertha";
  }
  return value.trim() || undefined;
}

function watchface(): string {
  try {
    const face = JSON.parse(fs.readFileSync(runtimeDataFile("watchface.json"), "utf8"))?.watchface;
    if (typeof face === "string" && face.trim()) {
      return face.trim();
    }
  } catch {
    // no override file: fall back to the env default
  }
  return process.env.WATCHFACE ?? "digital";
}

function buildRegistry(): { modules: Record<string, () => Module>; resolveDynamic: (name: string) => (() => Module) | undefined } {
  const fonts = {
    titleFont: loadFont("spleen-8x16.bdf"),
    // 5x8.bdf (Markus Kuhn's Unicode Fixed): same 5x8 metrics as
    // spleen-5x8, but with real Latin-1 glyphs - spleen-5x8 has no
    // umlauts (upstream ships ASCII only; our copy had empty stubs)
    textFont: loadFont("5x8.bdf"),
    smallFont: loadFont("4x6.bdf"),
    swearFont: loadFont("spleen-6x12.bdf"),
    // loaded up front, not in the watchfaces factory: the BDF parse
    // would otherwise cost the route's first activation ~250 ms
    // (ADR-0008: a switch must stay under 200 ms)
    watchfaceFont: loadFont("10x20.bdf"),
  };
  const kids = loadLessonPlans();

  // per-kid school modules for the rotation (single kid each, like the
  // GUI era where Helena and Mathilda were separate rotation entries)
  const perKidSchool = () =>
    kids.map(
      (kid) =>
        new SchoolModule([kid], { titleFont: fonts.titleFont, smallFont: fonts.smallFont })
    );

  // one pixelgifs module instance per factory call: standalone route and
  // school rotation share folder/query config but keep their own playback
  // state (the school slot shows whatever gif is current in its 5s window)
  const pixelGifs = () =>
    new PixelGifsModule(
      process.env.PIXEL_GIF_FOLDER ?? dataDir("pixelgifs"),
      fonts.textFont,
      process.env.GIPHY_API_KEY
        ? { giphy: { apiKey: process.env.GIPHY_API_KEY, query: pixelGifQuery(), limit: 12 } }
        : undefined
    );

  // spotify (issue #30): now playing on the matrix; registered only
  // when all three secrets are set. One instance per factory call, like
  // pixelGifs: the standalone route and the hud rotation keep their own
  // playback state. The access token never touches the env - the client
  // refreshes it from the refresh token on every boot.
  const spotify = () =>
    new SpotifyModule(
      new SpotifyApiClient(
        process.env.SPOTIFY_CLIENT_ID as string,
        process.env.SPOTIFY_CLIENT_SECRET as string,
        process.env.SPOTIFY_REFRESH_TOKEN as string
      ),
      {
        textFont: fonts.textFont, // 5x8: Markus Kuhn's Unicode Fixed
        smallFont: fonts.smallFont, // 4x6: the idle line
      }
    );

  // washing (issue #56): Home Connect washer status; registered only
  // when all four secrets are set. One instance per factory call, like
  // spotify: the standalone route and the hud rotation keep their own
  // countdown state. The client holds the SSE event stream (ADR-0009),
  // the access token never touches the env - it is refreshed from the
  // refresh token on every boot.
  const washingConfigured = () =>
    !!(
      process.env.HOMECONNECT_CLIENT_ID &&
      process.env.HOMECONNECT_CLIENT_SECRET &&
      process.env.HOMECONNECT_REFRESH_TOKEN &&
      process.env.HOMECONNECT_HAID
    );
  const washing = () =>
    new WashingModule(
      new HomeConnectApiClient(
        process.env.HOMECONNECT_CLIENT_ID as string,
        process.env.HOMECONNECT_CLIENT_SECRET as string,
        process.env.HOMECONNECT_REFRESH_TOKEN as string,
        process.env.HOMECONNECT_HAID as string
      ),
      {
        textFont: fonts.textFont, // 5x8: Markus Kuhn's Unicode Fixed
        smallFont: fonts.smallFont, // 4x6: the idle line
      }
    );

  // unifi (issue #29): network overview of the UniFi OS console;
  // registered only with host + API key set. One instance per factory
  // call, like the others: route and hud slot keep their own state.
  // The hud slot always rotates (no active() gating, #29: Q8) - unlike
  // spotify/washing the overview is reassurance, not a rarity.
  const unifiConfigured = () =>
    !!(process.env.UNIFI_HOST && process.env.UNIFI_API_KEY);
  const unifi = () =>
    new UnifiModule(
      process.env.UNIFI_HOST as string,
      process.env.UNIFI_API_KEY,
      fonts.textFont
    );

  // untis (issue #26): the kids' live timetables from WebUntis; one
  // module per configured kid, registered only with complete logins.
  // Standalone route only - deliberately not in the school rotation.
  const untisAccounts = untisAccountsFromEnv(process.env);
  // untis: one shared feed per kid (one login per update, counted
  // starts) behind four routes - the combined untis route and one
  // module per page kind for custom HUDs: untis-plan, untis-homework,
  // untis-exams. Timings from UNTIS_*_SECONDS.
  const untisKids = untisAccounts.map((account) => {
    const client = new UntisClient(account);
    return { name: account.name, feed: new UntisFeed(account.name, (today) => client.fetchAll(today)) };
  });
  const untisFonts = {
    titleFont: fonts.titleFont,
    textFont: fonts.textFont, // 5x8: Markus Kuhn's Unicode Fixed
    smallFont: fonts.smallFont, // 4x6: the week grid, like the School module
  };
  const untisTiming = untisTimingFromEnv(process.env);
  const untisRoute = (name: string, views?: UntisView[]) => () =>
    new UntisModule(untisKids, untisFonts, untisTiming, views, name);

  // kids news (issue #35): one service per factory call - the standalone
  // module and a kids footer each get their own instance. The translation
  // cache is deploy-excluded, it lives only on the Pi.
  const kidsNewsService = () =>
    new KidsNewsService({
      rssUrl: process.env.KIDSNEWS_URL ?? DEFAULT_KIDSNEWS_RSS_URL,
      cacheFile: dataDir("kidsnews.json"),
    });

  // commute (#110): home -> a destination via the BVG journey search;
  // registered only with COMMUTE_FROM set (the home coordinates). The
  // destinations live in data/commute.json (web UI / apps): one per
  // family member (commute/<person>) plus the on-demand one of the free
  // `commute` route, which shows COMMUTE_TO until something is chosen.
  const commuteConfig = commuteConfigFromEnv(process.env);
  const commuteFile = () => runtimeDataFile("commute.json");
  const commute = (destination: () => CommuteDestination | null, activeWhen?: () => boolean) =>
    new CommuteModule(
      commuteConfig!,
      {
        titleFont: fonts.titleFont, // spleen-8x16: „Los in 7 min“
        textFont: fonts.textFont, // 5x8: line names, alternatives
        smallFont: fonts.smallFont, // 4x6: times and stops under the timeline
      },
      destination,
      undefined,
      undefined,
      activeWhen
    );
  /** The tasks roster plus anyone already in commute.json (school slots). */
  const commutePersons = (): string[] => {
    let roster: string[] = [];
    try {
      const persons = JSON.parse(fs.readFileSync(runtimeDataFile("tasks.json"), "utf8"))?.persons;
      roster = Array.isArray(persons) ? persons.map(String) : [];
    } catch {
      roster = [];
    }
    if (!roster.length) {
      roster = ["Helena", "Mathilda", "Karina", "Jan"]; // the tasks store's default roster
    }
    const names = [...roster, ...Object.keys(readCommute(commuteFile()).people)];
    return names.filter((name, i) => names.findIndex((n) => personSlug(n) === personSlug(name)) === i);
  };
  const freeDestination = (): CommuteDestination => {
    const onDemand = readCommute(commuteFile()).onDemand;
    if (onDemand) {
      return { label: onDemand.name, target: onDemand };
    }
    const to = commuteConfig?.to ?? SPITTELMARKT;
    const name = to === SPITTELMARKT ? "Spittelmarkt" : "Ziel";
    return { label: name, target: { type: "stop", id: to, name } };
  };
  const personDestination = (slug: string) => (): CommuteDestination | null => {
    const found = findPerson(commuteFile(), slug);
    return found ? { label: found.name, target: found.person.target } : null;
  };
  /** commute/<person> routes: known only while the person has a destination. */
  const resolveCommute = (name: string): (() => Module) | undefined => {
    if (!commuteConfig || !name.startsWith("commute/")) {
      return undefined;
    }
    const slug = name.slice("commute/".length);
    return findPerson(commuteFile(), slug) ? () => commute(personDestination(slug)) : undefined;
  };

  const registry: Record<string, () => Module> = {
    // the school display: lesson plans, alternating with the calendar
    // when CALENDAR_URL is configured (same rotation pattern as soccer)
    school: () => {
      const children: Module[] = [
        new SchoolModule(kids, fonts),
        // the weekly chores screen rides along in the school rotation
        new TasksModule("schoolchores", runtimeDataFile("tasks.json"), {
          titleFont: fonts.titleFont,
          textFont: fonts.textFont,
          smallFont: fonts.smallFont,
          nameFont: fonts.swearFont, // spleen-6x12: the middle size
        }, {
          choresOnly: true,
        }),
      ];
      if (process.env.CALENDAR_URL) {
        children.push(new CalendarModule(process.env.CALENDAR_URL as string, fonts.textFont));
      }
      if (process.env.BVG_STATIONS) {
          children.push(new BvgModule((process.env.BVG_STATIONS as string).split(" "), fonts.textFont));
      }
      // #110: one slot per family member; a slot only shows while the
      // person has a destination with „im School-HUD“ - checked live,
      // the rotation instance lives as long as the display child
      if (commuteConfig) {
        for (const name of commutePersons()) {
          const slug = personSlug(name);
          children.push(
            commute(personDestination(slug), () => findPerson(commuteFile(), slug)?.person.school === true)
          );
        }
      }
      return new RotationModule("school", children);
    },
    weather: () => new WeatherModule(),
    // the 7-day forecast as one compact frame (issue #21)
    weatherweek: () => new WeatherWeekModule(fonts.smallFont),
  };

  if (process.env.CALENDAR_URL) {
    registry["calendar"] = () =>
      new CalendarModule(process.env.CALENDAR_URL as string, fonts.textFont);
  }
  // untis (issue #26): the live timetable route
  if (untisAccounts.length) {
    registry["untis"] = untisRoute("untis");
    registry["untis-plan"] = untisRoute("untis-plan", ["plan"]);
    registry["untis-homework"] = untisRoute("untis-homework", ["homework"]);
    registry["untis-exams"] = untisRoute("untis-exams", ["exams"]);
  }
  // #78: the favorite team is highlighted on every soccer page
  const favorite = soccerFavorite();
  // #102: OpenLigaDB matchday with the ESPN live overlay (ADR-0014)
  const matchday = (league: string) => new SoccerModule(league, fonts, withEspnLive(), favorite);
  const table = (league: string) => new SoccerTableModule(league, fonts, { favorite });
  const scorers = (league: string) => new SoccerScorersModule(league, fonts, { favorite });
  registry["soccer-bl1"] = () => matchday("bl1");
  registry["soccer-bl2"] = () => matchday("bl2");
  registry["soccer-table-bl1"] = () => table("bl1");
  registry["soccer-table-bl2"] = () => table("bl2");
  registry["soccer-scorers-bl1"] = () => scorers("bl1");
  registry["soccer-scorers-bl2"] = () => scorers("bl2");
  // per league matchday -> table -> scorers (#78); the table holds
  // 18 rows of small print, so it stays 8 s instead of 5
  const TABLE_SECONDS = 8;
  registry["soccer"] = () =>
    new RotationModule("soccer", [
      matchday("bl1"),
      { module: table("bl1"), seconds: TABLE_SECONDS },
      scorers("bl1"),
      matchday("bl2"),
      { module: table("bl2"), seconds: TABLE_SECONDS },
      scorers("bl2"),
    ]);
  if (commuteConfig) {
    registry["commute"] = () => commute(freeDestination);
  }
  if (process.env.BVG_STATIONS) {
    registry["bvg"] = () =>
      new BvgModule((process.env.BVG_STATIONS as string).split(" "), fonts.textFont);
  }
  if (process.env.FLUIDD_URL) {
    registry["fluidd"] = () =>
      new FluiddModule(
        process.env.FLUIDD_URL as string,
        process.env.MOONRAKER_API_KEY,
        fonts.textFont
      );
  }
  // webcam (issue #64): the printer camera, full panel; the snapshot
  // URL is discovered via Moonraker, WEBCAM_URL only overrides it
  if (process.env.FLUIDD_URL || process.env.WEBCAM_URL) {
    registry["webcam"] = () =>
      new WebcamModule(
        fonts.textFont,
        new MoonrakerWebcamClient(
          (process.env.FLUIDD_URL ?? process.env.WEBCAM_URL) as string,
          process.env.MOONRAKER_API_KEY,
          process.env.WEBCAM_URL
        )
      );
  }
  // unifi (issue #29): the route shows the overview („Netzwerk OK" or
  // alarm); registered only with host + API key set
  if (unifiConfigured()) {
    registry["unifi"] = unifi;
    // unifidetail (issue #65): the dashboard route, laid out like the
    // status page (title line, blue keys, colored values) - deliberately
    // no hud slot and no footer line, those belong to the overview
    registry["unifidetail"] = () =>
      new UnifiDetailModule(process.env.UNIFI_HOST as string, process.env.UNIFI_API_KEY, {
        titleFont: fonts.swearFont, // spleen-6x12: the middle size
        textFont: fonts.textFont, // 5x8: Markus Kuhn's Unicode Fixed
      });
  }
  // spotify (issue #30): the route shows the idle line when nothing
  // plays; registered only with all three secrets set
  if (
    process.env.SPOTIFY_CLIENT_ID &&
    process.env.SPOTIFY_CLIENT_SECRET &&
    process.env.SPOTIFY_REFRESH_TOKEN
  ) {
    registry["spotify"] = spotify;
  }
  // washing (issue #56): the route shows the idle line when the machine
  // is off; registered only with all four Home Connect values set
  if (washingConfigured()) {
    registry["washing"] = washing;
  }
  // always registered: the default feed needs no configuration
  registry["newsticker"] = () =>
    new NewstickerModule(
      process.env.NEWS_RSS_URL ?? DEFAULT_NEWS_RSS_URL,
      fonts.textFont,
      fonts.smallFont
    );
  // kids news: BBC Newsround articles, translated to German via Mistral
  registry["kidsnews"] = () =>
    new KidsNewsModule(kidsNewsService(), {
      headlineFont: fonts.swearFont, // spleen-6x12: the middle size
      smallFont: fonts.smallFont,
    });

  // word of the day (issue #24): DWDS "Artikel des Tages"; the cache is
  // deploy-excluded like kidsnews.json, the fallback seed is committed
  registry["wordoftheday"] = () =>
    new WordOfTheDayModule(
      new WordOfTheDayService({
        url: process.env.WORD_OF_THE_DAY_URL ?? DEFAULT_WORD_OF_THE_DAY_URL,
        cacheFile: dataDir("wordoftheday-cache.json"),
        fallbackFile: dataDir("wordoftheday.json"),
      }),
      {
        wordFont: fonts.swearFont, // spleen-6x12: the middle size
        textFont: fonts.textFont, // 5x8: Markus Kuhn's Unicode Fixed
      }
    );

  // family tasks: weekly chores + personal todo lists (JSON from the API)
  registry["tasks"] = () =>
    new TasksModule("tasks", runtimeDataFile("tasks.json"), {
      titleFont: fonts.titleFont,
      textFont: fonts.textFont,
      smallFont: fonts.smallFont,
      nameFont: fonts.swearFont, // spleen-6x12: the middle size
    });

  // the three original standalone children, now display modules
  registry["screensaver"] = () => new ScreensaverModule();
  // the ambience moods (issue #68): full-panel lava lamp and campfire,
  // always registered (no secrets), deliberate mood light like draw
  registry["lava"] = () => new AmbienceModule("lava");
  registry["campfire"] = () => new AmbienceModule("campfire");
  registry["imageslider"] = () =>
    new ImageSliderModule(
      process.env.IMAGE_FOLDER ?? dataDir("images"),
      fonts.textFont
    );
  // pixel art gifs: local folder playback, optionally filled from giphy
  // (the folder is deploy-excluded, so the module creates and owns it)
  registry["pixelgifs"] = pixelGifs;
  // watch faces (issue #28): digital, analog or binary clock in the full
  // content area; the face comes from data/watchface.json or WATCHFACE,
  // re-read per frame for seamless switches.
  // Font: 10x20.bdf (Markus Kuhn's Unicode Fixed 10x20, the 5x8.bdf
  // family - the assets ship no spleen-10x20, and spleen-12x24 at 24 px
  // never fits the ~24 px content area of a 64 px panel)
  registry["watchfaces"] = () => new WatchfacesModule(() => watchface(), fonts.watchfaceFont);
  registry["schimpfolino"] = () =>
    new SchimpfolinoModule(dataDir("dictionary"), fonts.titleFont);
  // joke of the day (issue #25): always registered - the default endpoint
  // needs no configuration, the local fallback file sits next to the others
  registry["jokeoftheday"] = () =>
    new JokeOfTheDayModule(fonts.textFont, {
      url: process.env.JOKE_URL,
      fallbackFile: dataDir("jokes.json"),
    });
  registry["draw"] = () =>
    new DrawModule({
      "5x8": fonts.textFont, // Markus Kuhn's Unicode Fixed
      "6x12": fonts.swearFont, // spleen-6x12: the middle size
      "8x16": fonts.titleFont, // spleen-8x16
    });

  // status (issue #44): version + system state, always registered - it
  // needs no secrets, reads the system directly on the Pi. No hud entry:
  // the rotation shows content, status is a look-up route like draw.
  registry["status"] = () =>
    new StatusModule({
      versionFont: fonts.swearFont, // spleen-6x12: the middle size
      textFont: fonts.textFont, // 5x8: Markus Kuhn's Unicode Fixed
      smallFont: fonts.smallFont, // 4x6: the signature line
    });


  // the rotation = the old GUI content: everything available, 5 s each
  registry["hud"] = () => {
    const children: Module[] = [];
    if (process.env.BVG_STATIONS) {
      children.push(
        new BvgModule((process.env.BVG_STATIONS as string).split(" "), fonts.textFont)
      );
    }
    if (process.env.FLUIDD_URL) {
      children.push(
        new FluiddModule(
          process.env.FLUIDD_URL as string,
          process.env.MOONRAKER_API_KEY,
          fonts.textFont
        )
      );
    }
    // unifi always takes a hud slot (#29: Q8 - the overview always
    // rotates; the ADR-0006 active() gating stays with spotify/washing)
    if (unifiConfigured()) {
      children.push(unifi());
    }
    // spotify only takes a hud slot while a track exists (paused counts,
    // 204 does not) - ADR-0006's active() gating
    if (
      process.env.SPOTIFY_CLIENT_ID &&
      process.env.SPOTIFY_CLIENT_SECRET &&
      process.env.SPOTIFY_REFRESH_TOKEN
    ) {
      children.push(spotify());
    }
    // washing only takes a hud slot while a program is relevant: running,
    // finished (30 min) or demanding attention (ADR-0006, issue #56)
    if (washingConfigured()) {
      children.push(washing());
    }
    if (process.env.CALENDAR_URL) {
      children.push(
        new CalendarModule(process.env.CALENDAR_URL as string, fonts.textFont)
      );
    }
    // hud keeps the matchday only (#78), favorite highlighted
    children.push(matchday("bl1"));
    children.push(matchday("bl2"));
    children.push(...perKidSchool());
    return new RotationModule("hud", children);
  };

  /**
   * Dynamic hud/<id> routes (#58): resolved from data/huds.json on
   * every activation - a HUD written in the web UI is startable
   * without a child respawn. Children come from the same registry as
   * the built-in routes, cached per HUD+module: re-activating a HUD
   * pauses and resumes its children instead of refetching everything.
   * draw, video, screensaver, lava, campfire and webcam own the full panel, a hud never
   * rotates itself - those are rejected here, unknown names likewise.
   */
  const NOT_ROTATABLE = new Set([
    "hud",
    "draw",
    "screensaver",
    "video",
    "lava",
    "campfire",
    "webcam",
  ]);
  const childCache = new Map<string, Module>();
  const hudsFile = () => runtimeDataFile("huds.json");
  const resolveDynamic = (name: string): (() => Module) | undefined => {
    if (name.startsWith("commute/")) {
      return resolveCommute(name);
    }
    if (!name.startsWith("hud/")) {
      return undefined;
    }
    const id = name.slice("hud/".length);
    const smallFont = fonts.smallFont;
    return () =>
      new CustomHudModule(
        id,
        () => findHud(hudsFile(), id),
        (moduleName) => {
          if (NOT_ROTATABLE.has(moduleName) || moduleName.startsWith("hud/")) {
            return null;
          }
          // a family member's commute view is a dynamic route (#110)
          const factory = registry[moduleName] ?? resolveCommute(moduleName);
          if (!factory) {
            return null;
          }
          const key = `${id}/${moduleName}`;
          let child = childCache.get(key);
          if (!child) {
            child = factory();
            childCache.set(key, child);
          }
          return child;
        },
        smallFont
      );
  };

  return { modules: registry, resolveDynamic };
}

async function main(): Promise<void> {
  const arg = process.argv.find((a) => a.startsWith("--module="));
  const initialModule = arg ? arg.split("=")[1] : "hud";

  const { modules: registry, resolveDynamic } = buildRegistry();
  if (!registry[initialModule] && !resolveDynamic(initialModule)) {
    console.error(`Unknown module: ${initialModule}. Known: ${Object.keys(registry).join(", ")}`);
    process.exit(1);
  }

  const renderer = new RealRenderer();
  const weather = new WeatherWidget();
  const header = new DisplayHeader(
    {
      titleFont: loadFont("spleen-8x16.bdf"),
      textFont: loadFont("5x8.bdf"),
    },
    { weather }
  );
  const dispatcher = new ModuleDispatcher({
    registry,
    // dynamic hud/<id> routes resolve through data/huds.json (#58)
    resolveModule: resolveDynamic,
    contentPadding: CONTENT_PADDING,
    frameMs: FRAME_MS,
    footerFor: (name) => {
      // a custom HUD's footer comes from its definition, not the env (#58)
      if (name.startsWith("hud/")) {
        const entry = findHud(runtimeDataFile("huds.json"), name.slice("hud/".length));
        return entry ? hudFooterConfig(entry.footer) : undefined;
      }
      return footerConfigFor(name);
    },
    errorFont: loadFont("5x8.bdf"),
    createFooter: () => new FooterTickerWidget(loadFont("4x6.bdf")),
    createKidsService: kidsNewsService,
    // status footer (#57): own read-only clients per configured source;
    // a source without its env (FLUIDD_URL / HOMECONNECT_*) stays dark
    createStatusService: (sources, fallbackUrl) =>
      new StatusFooterService({
        sources: sources as StatusSource[],
        fallbackFeedUrl: fallbackUrl,
        fluiddClient: sources.includes("fluidd")
          ? process.env.FLUIDD_URL
            ? new MoonrakerClient(process.env.FLUIDD_URL as string, process.env.MOONRAKER_API_KEY)
            : warnMissingFooterEnv("fluidd", "FLUIDD_URL")
          : undefined,
        washingClient: sources.includes("washing")
          ? process.env.HOMECONNECT_CLIENT_ID &&
            process.env.HOMECONNECT_CLIENT_SECRET &&
            process.env.HOMECONNECT_REFRESH_TOKEN &&
            process.env.HOMECONNECT_HAID
            ? new HomeConnectApiClient(
                process.env.HOMECONNECT_CLIENT_ID as string,
                process.env.HOMECONNECT_CLIENT_SECRET as string,
                process.env.HOMECONNECT_REFRESH_TOKEN as string,
                process.env.HOMECONNECT_HAID as string
              )
            : warnMissingFooterEnv("washing", "HOMECONNECT_*")
          : undefined,
        unifiClient: sources.includes("unifi")
          ? process.env.UNIFI_HOST && process.env.UNIFI_API_KEY
            ? new UnifiProxyClient(
                process.env.UNIFI_HOST as string,
                process.env.UNIFI_API_KEY
              )
            : warnMissingFooterEnv("unifi", "UNIFI_HOST")
          : undefined,
        // #102: the favorite's live score; dark with SOCCER_FAVORITE_TEAM= (empty)
        teamScore: sources.includes("team")
          ? soccerFavorite()
            ? new TeamLiveScore(soccerFavorite() as string, { fetcher: withEspnLive() })
            : warnMissingFooterEnv("team", "SOCCER_FAVORITE_TEAM")
          : undefined,
      }),
    header,
    banner: new VoiceBanner(loadFont("5x8.bdf")),
  });

  // first light like the old respawn world: the initial module's start()
  // (its first data fetch) is awaited before the frame loop begins; every
  // later switch starts in the background, the frame loop keeps drawing
  // (ADR-0008)
  if (!(await dispatcher.activate(initialModule, { awaitStart: true }))) {
    process.exit(1);
  }
  await weather.start();

  // the host always spawns this child with an IPC channel (ADR-0008):
  // switch requests change the active module in-process, everything else
  // reaches the active interactive module (draw)
  process.on("message", (message: any) => dispatcher.handleMessage(message));
  console.log("[display] listening for IPC messages from the parent");

  const clock = new RealClock(renderer, dispatcher.frameMs());
  clock.start(() => {
    dispatcher.drawFrame(renderer);
    // the rate is re-evaluated per frame for the active module: a switch
    // changes it on the very next frame
    clock.frameMs = dispatcher.frameMs();
  });
}

main().catch((error) => {
  console.error("[display] fatal:", error);
  process.exit(1);
});
