import { normalizeUtterance } from "./normalize.js";

/**
 * What Uschi knows about her modules (#2). `words` are the spoken names
 * the fast path matches locally ("Druckstatus" -> fluidd); `shows` tells
 * the LLM what is on the display, so it also finds the module for a
 * free sentence ("Ist mein Druck bald fertig?"). A new route in SERVICES
 * needs an entry here (test/voice/modules.test.ts checks it).
 */
export interface ModuleInfo {
  shows: string;
  words: string[];
}

export const MODULES: Record<string, ModuleInfo> = {
  hud: {
    shows: "Übersicht im Wechsel: Wetter von jetzt, Kalender, BVG, 3D-Druck und mehr",
    words: ["wetter", "hud", "übersicht", "kalender", "termine", "startseite"],
  },
  hudschool: {
    shows: "Schul-Übersicht im Wechsel: Stundenpläne der Kinder, Kalender, Aufgaben",
    words: ["schule", "school", "schul hud", "schulhud", "schulübersicht"],
  },
  untis: {
    shows: "Stundenplan der Woche aus WebUntis mit Vertretungen und Ausfall, dazu Hausaufgaben und Klassenarbeiten",
    words: ["stundenplan", "untis", "vertretungsplan", "vertretung", "schulstunden"],
  },
  "untis-plan": { shows: "nur der Stundenplan aus WebUntis", words: ["nur stundenplan"] },
  "untis-homework": { shows: "nur die offenen Hausaufgaben", words: ["hausaufgaben", "hausaufgabe"] },
  "untis-exams": {
    shows: "nur die nächsten Klassenarbeiten und Tests",
    words: ["klassenarbeiten", "klassenarbeit", "prüfungen", "tests", "arbeiten"],
  },
  soccer: {
    shows: "Fußball: Spieltag, Tabelle, Torschützen und Live-Ergebnisse der 1. und 2. Bundesliga",
    words: ["fußball", "fussball", "soccer", "bundesliga", "tabelle", "fußballergebnisse", "spielstand", "livescore"],
  },
  bvg: {
    shows: "Abfahrten von Bus und Bahn an den Haltestellen in der Nähe",
    words: ["bvg", "bahn", "bus", "u bahn", "s bahn", "tram", "abfahrten", "abfahrt", "fahrplan", "haltestelle"],
  },
  commute: {
    shows: "Arbeitsweg mit Bus und Bahn von zu Hause zum Spittelmarkt: wann ich los muss, Umstiege, Verspätungen",
    words: ["arbeitsweg", "spittelmarkt", "weg zur arbeit", "zur arbeit", "pendeln", "commute"],
  },
  fluidd: {
    shows: "Status des 3D-Druckers: Fortschritt, Restzeit und Temperaturen des laufenden Drucks",
    words: [
      "druckstatus", "drucker", "3d drucker", "3d druck", "druck", "druckerstatus", "druckfortschritt",
      "druckjob", "fluidd", "fluid",
    ],
  },
  webcam: {
    shows: "Live-Kamerabild vom 3D-Drucker",
    words: ["druckerkamera", "kamera", "webcam", "druckerbild", "kamerabild"],
  },
  spotify: {
    shows: "die gerade laufende Musik auf Spotify: Titel, Künstler, Cover",
    words: ["musik", "spotify", "lied", "song", "musiktitel"],
  },
  washing: {
    shows: "Waschmaschine: Programm, Restzeit und Fortschritt",
    words: ["waschmaschine", "wäsche", "waschstatus", "waschgang", "waschprogramm"],
  },
  unifi: {
    shows: "ob das Heimnetz in Ordnung ist und wie viele Geräte verbunden sind",
    words: ["netzwerk", "netz", "wlan", "netzwerkstatus", "heimnetz"],
  },
  unifidetail: {
    shows: "Internet im Detail: Geschwindigkeit, Latenz, Anbieter, aktueller Datenverkehr",
    words: ["netz details", "netzwerkdetails", "internet", "speedtest", "internetgeschwindigkeit"],
  },
  lava: { shows: "Lavalampe zum Anschauen", words: ["lava", "lavalampe"] },
  campfire: { shows: "Lagerfeuer zum Anschauen", words: ["lagerfeuer", "feuer", "kaminfeuer", "kamin"] },
  newsticker: {
    shows: "aktuelle Nachrichten-Schlagzeilen",
    words: ["nachrichten", "news", "schlagzeilen", "tagesschau"],
  },
  kidsnews: {
    shows: "Nachrichten für Kinder",
    words: ["kindernachrichten", "kids news", "kinder news", "nachrichten für kinder"],
  },
  wordoftheday: { shows: "das Wort des Tages mit Erklärung", words: ["wort des tages", "tageswort"] },
  tasks: {
    shows: "Aufgabenplan der Kinder im Haushalt und die persönlichen Todo-Listen",
    words: ["aufgaben", "todos", "to dos", "todo liste", "to do liste", "todo listen", "tasks", "haushaltsplan", "aufgabenliste"],
  },
  imageslider: { shows: "eigene Bilder als Diashow", words: ["bilder", "fotos", "images", "diashow"] },
  pixelgifs: { shows: "animierte Pixel-GIFs", words: ["gifs", "gif", "pixel gifs", "animationen"] },
  watchfaces: { shows: "große Uhr", words: ["uhr", "uhrzeit"] },
  weatherweek: {
    shows: "Wettervorhersage für die nächsten sieben Tage, auch für morgen und das Wochenende",
    words: ["wochenwetter", "wetterwoche", "wettervorhersage", "vorhersage", "wetterbericht", "wetter woche"],
  },
  status: {
    shows: "Uschis eigener Zustand: Version, Temperatur, Speicher, Laufzeit, Token-Verbrauch",
    words: ["status", "systemstatus", "uschi status", "version"],
  },
  video: { shows: "das gespeicherte Video", words: ["video"] },
  screensaver: { shows: "Bildschirmschoner", words: ["bildschirmschoner", "screensaver"] },
  schimpfolino: { shows: "lustige, harmlose Schimpfwörter", words: ["schimpfolino", "schimpfwort", "schimpfwörter"] },
  jokeoftheday: { shows: "der Witz des Tages", words: ["witz", "witz des tages"] },
  draw: { shows: "leere Malfläche zum Malen über Web oder App", words: ["malen", "zeichnen", "draw", "malfläche"] },
};

const BY_WORD = new Map<string, string>();
for (const [route, info] of Object.entries(MODULES)) {
  for (const word of info.words) {
    BY_WORD.set(word, route);
  }
}

/** The startable route for a spoken name or a route name, else null. */
export function routeFor(name: string, knownRoutes: string[]): string | null {
  const raw = name.trim().toLowerCase();
  const candidates = knownRoutes.includes(raw)
    ? [raw]
    : [BY_WORD.get(normalizeUtterance(name)), ...commuteRoutesFor(name)];
  return candidates.find((route): route is string => !!route && knownRoutes.includes(route)) ?? null;
}

/** „Weg von Helena“, „Helenas Weg“, „Helena Weg“ -> commute/helena (#110). */
const COMMUTE_OF = /^(?:arbeitsweg|schulweg|weg|fahrt) (?:von|für) (\S+)$/;
const COMMUTE_OWN = /^(\S+?) (?:arbeitsweg|schulweg|weg|fahrt)$/;

function commuteRoutesFor(name: string): string[] {
  const utterance = normalizeUtterance(name);
  const person = (utterance.match(COMMUTE_OF) ?? utterance.match(COMMUTE_OWN))?.[1];
  // „Helenas Weg“: try the name without the genitive s first
  return person ? [`commute/${person.replace(/s$/, "")}`, `commute/${person}`] : [];
}

/** One line per module for the LLM; aliases without an entry stay out. */
export function describeModules(routes: string[]): string {
  return routes
    .filter((route) => MODULES[route])
    .map((route) => `- ${route}: ${MODULES[route].shows} (auch: ${MODULES[route].words.slice(0, 4).join(", ")})`)
    .join("\n");
}
