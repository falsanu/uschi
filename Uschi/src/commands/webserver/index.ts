import { Command } from "@oclif/core";
import { ServiceManager } from "../../ServiceManager/ServiceManager.js";
import dotenv from "dotenv";
import * as fs from "fs";
import path from "path";
// Single .env at the repo root; the host loads it and passes the
// environment to every spawned child.
dotenv.config({ path: path.resolve(process.cwd(), "..", ".env") });

import express, { Express, Request, Response } from "express";
import cors from "cors";
import { TasksStore, CHORE_KIDS } from "./tasks-store.js";
import { HudsStore, HudInput, ValidationError, isValidHudId } from "./huds-store.js";
import { CommuteStore, CommuteValidationError, locationToTarget } from "./commute-store.js";
import { readSystemStatus } from "./status.js";
import { Server } from "socket.io";
import { playbackDevice, captureDevice } from "../../voice/audio-device.js";
import { MistralVoice } from "../../voice/mistral-voice.js";
import { Speaker } from "../../voice/speaker.js";
import { VoiceAssistant, ToolHost, chattinessFrom } from "../../voice/assistant.js";
import { VoiceService, BannerLine, ERROR_COLOR, TRANSCRIPT_COLOR } from "../../voice/voice-service.js";
import { VoiceChild } from "../../voice/voice-child.js";
import { VoiceSettings, VOICE_SETTINGS_FILE, validSensitivity } from "../../voice/voice-settings.js";
import { Ears } from "../../voice/ears.js";
import { waitForMicClosed } from "../../voice/mic-closed.js";
import {
  parseVideoUrl,
  probeVideoUrl,
  pushRecent,
  toModuleToken,
} from "../../Services/VideoService/videolink.js";
import { Readable } from "stream";
import {
  authHeader,
  fileUrl,
  folderUrl,
  isPlainName,
  nextcloudConfig,
  parsePropfind,
  preparedUrl,
  previewUrl,
  PROPFIND_BODY,
} from "../../Services/VideoService/nextcloud.js";

// frontend route param -> internal service name
const SERVICES: Record<string, string> = {
  // display-backed services: the one display child switches its module
  // in-process over the IPC channel (ADR-0008); draw is just another
  // module of the same child now
  hud: "DisplayService:hud",
  hudschool: "DisplayService:school",
  display: "DisplayService:hud",
  gui: "DisplayService:hud",
  soccer: "DisplayService:soccer",
  bvg: "DisplayService:bvg",
  commute: "DisplayService:commute",
  fluidd: "DisplayService:fluidd",
  webcam: "DisplayService:webcam",
  spotify: "DisplayService:spotify",
  washing: "DisplayService:washing",
  unifi: "DisplayService:unifi",
  unifidetail: "DisplayService:unifidetail",
  lava: "DisplayService:lava",
  campfire: "DisplayService:campfire",
  newsticker: "DisplayService:newsticker",
  kidsnews: "DisplayService:kidsnews",
  wordoftheday: "DisplayService:wordoftheday",
  untis: "DisplayService:untis",
  "untis-plan": "DisplayService:untis-plan",
  "untis-homework": "DisplayService:untis-homework",
  "untis-exams": "DisplayService:untis-exams",
  tasks: "DisplayService:tasks",
  imageslider: "DisplayService:imageslider",
  pixelgifs: "DisplayService:pixelgifs",
  watchfaces: "DisplayService:watchfaces",
  weatherweek: "DisplayService:weatherweek",
  status: "DisplayService:status",
  video: "VideoService",
  screensaver: "DisplayService:screensaver",
  schimpfolino: "DisplayService:schimpfolino",
  jokeoftheday: "DisplayService:jokeoftheday",
  draw: "DisplayService:draw",
};

export default class Webserver extends Command {
  serviceManager = new ServiceManager();

  static description = "Starts a Webserver to control Uschi";

  async run(): Promise<void> {
    // the custom HUD store (#58): data/huds.json, deploy-excluded like
    // the tasks store - the web UI writes it, the display child reads it
    const hudsStore = new HudsStore(
      path.resolve(import.meta.dirname, "..", "..", "..", "..", "data", "huds.json")
    );
    // commute destinations (#110): data/commute.json, deploy-excluded;
    // the web UI and the apps write it, the display child reads it
    const commuteStore = new CommuteStore(
      path.resolve(import.meta.dirname, "..", "..", "..", "..", "data", "commute.json")
    );
    /** commute/<person> for everyone with a destination. */
    const commuteRoutes = (): string[] =>
      Object.keys(commuteStore.personRoutes()).map((slug) => `commute/${slug}`);
    /** Every route the startup display may be: static routes + hud/<id>. */
    const knownRoutes = (): string[] => {
      try {
        return [
          ...Object.keys(SERVICES),
          ...hudsStore.list().map((hud) => `hud/${hud.id}`),
          ...commuteRoutes(),
        ];
      } catch {
        return [...Object.keys(SERVICES), ...commuteRoutes()]; // unreadable huds file
      }
    };

    // START_SERVICE: the display to bring up on startup, using the same
    // route names as the frontend (hudschool, soccer, draw, ...).
    // The HUD file's startup route wins (#58, set via PUT /api/startup);
    // unknown or missing values fall back to the env, then to draw.
    const fileStartup = hudsStore.startupRoute(knownRoutes());
    const startupRoute = fileStartup ?? process.env.START_SERVICE ?? "draw";
    const startupEntry =
      SERVICES[startupRoute] ??
      (startupRoute.startsWith("hud/") ? `DisplayService:${startupRoute}` : undefined) ??
      SERVICES.draw;
    const [startupName, startupModule] = startupEntry.split(":");
    console.log(`Starting startup service: ${startupRoute} -> ${startupEntry}`);
    this.serviceManager.runService(startupName, startupModule);

    const app: Express = express();
    const port = process.env.PORT || 3000;
    // CORS: same-origin in production - the webserver serves the frontend
    // itself, so no cross-origin requests happen. CORS_ORIGIN lets one
    // explicit origin through for development (e.g. the vite dev server
    // at http://localhost:5173 talking to a remote webserver).
    const corsOrigin = process.env.CORS_ORIGIN;
    app.use(cors(corsOrigin ? { origin: corsOrigin } : { origin: false }));
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));
    // The built frontend lives inside the deploy tree (one root on the Pi);
    // FRONTEND_DIST can override it.
    const frontendDist = process.env.FRONTEND_DIST || "../frontend/dist";
    app.use(express.static(frontendDist));
    // the frontend's client-side pages: a reload or a bookmark on one of
    // them gets the app shell, the router picks the page. An explicit list
    // keeps unknown API paths a plain 404. Keep in step with
    // frontend/src/Router.tsx.
    const frontendPages = ["/video", "/weg", "/tasks", "/huds", "/malen", "/uhr", "/gifs", "/sprechen"];
    app.get(frontendPages, (req: Request, res: Response) => {
      res.sendFile(path.resolve(frontendDist, "index.html"));
    });

    // two registrations, one handler: express routes match one path
    // segment per :param, so hud/<id> needs its own route (#58). The
    // SERVICES lookup below treats both shapes identically.
    const startService = async (req: Request, res: Response): Promise<any> => {
      // express 5 types params as string | string[]
      const requested = req.params.id
        ? `hud/${Array.isArray(req.params.id) ? req.params.id[0] : req.params.id}`
        : req.params.person
          ? `commute/${Array.isArray(req.params.person) ? req.params.person[0] : req.params.person}`
          : Array.isArray(req.params.service)
          ? req.params.service[0]
          : req.params.service;
      console.log("Should start service", requested);

      if (requested === "off") {
        this.serviceManager.stopAll();
        res.json({ service: "off" });
        return;
      }

      const serviceEntry = SERVICES[requested];
      if (requested.startsWith("commute/")) {
        // a family member's commute view (#110): exists while the person
        // has a destination; the display child resolves it on its own
        if (!commuteRoutes().includes(requested)) {
          res.status(404).json({ error: `kein Ziel für ${requested.slice("commute/".length)}` });
          return;
        }
        const ok = await this.serviceManager.runService("DisplayService", requested);
        if (!ok) {
          res.status(500).json({ error: `failed to start service: ${requested}` });
          return;
        }
        res.json({ service: requested });
        return;
      }
      if (!serviceEntry && requested.startsWith("hud/") && isValidHudId(requested.slice(4))) {
        // a custom HUD route (#58): data/huds.json decides whether it
        // exists - the display child resolves the module on its own
        const id = requested.slice(4);
        let hud;
        try {
          hud = hudsStore.find(id);
        } catch {
          hud = undefined; // unreadable file: no HUD to start
        }
        if (!hud) {
          res.status(404).json({ error: `unknown hud: ${id}` });
          return;
        }
        // Re-requesting the running module is a ServiceManager no-op -
        // but the web UI's "Aktivieren" must show fresh edits, so flip
        // briefly to another module and back (#58 grilling: visible
        // flip, no hot reload)
        if (this.serviceManager.activeModule === requested) {
          await this.serviceManager.runService("DisplayService", "status");
        }
        const ok = await this.serviceManager.runService("DisplayService", requested);
        if (!ok) {
          res.status(500).json({ error: `failed to start service: ${requested}` });
          return;
        }
        res.json({ service: requested });
        return;
      }
      if (!serviceEntry) {
        res.status(404).json({ error: `unknown service: ${requested}` });
        return;
      }
      const [serviceName, module] = serviceEntry.split(":");

      const ok = await this.serviceManager.runService(serviceName, module);
      if (!ok) {
        res.status(500).json({ error: `failed to start service: ${requested}` });
        return;
      }
      res.json({ service: requested });
    };
    app.get("/startservice/:service", startService);
    app.get("/startservice/hud/:id", startService);
    app.get("/startservice/commute/:person", startService);

    // ---- commute (#110): destinations per family member + on demand ----
    const commuteState = () => {
      const data = commuteStore.read();
      return {
        persons: tasksStore.read().persons,
        people: data.people,
        onDemand: data.onDemand ?? null,
        recent: data.recent,
      };
    };
    const commuteError = (res: Response, error: unknown): any => {
      if (error instanceof CommuteValidationError) {
        return res.status(400).json({ error: error.message });
      }
      console.error("[commute] store failed:", error);
      return res.status(500).json({ error: "Ziele konnten nicht gespeichert werden" });
    };

    app.get("/api/commute", (req: Request, res: Response) => {
      res.json(commuteState());
    });

    // the BVG location search (stops, addresses, places), proxied so the
    // apps need no second host and get ready-to-store targets
    app.get("/api/commute/search", async (req: Request, res: Response): Promise<any> => {
      const query = String(req.query.q ?? "").trim();
      if (query.length < 2) {
        return res.json({ results: [] });
      }
      try {
        const url = new URL("https://v6.bvg.transport.rest/locations");
        url.searchParams.set("query", query);
        url.searchParams.set("results", "8");
        url.searchParams.set("linesOfStops", "false");
        const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const locations = (await response.json()) as unknown[];
        res.json({ results: locations.map(locationToTarget).filter(Boolean) });
      } catch (error: any) {
        console.error("[commute] search failed:", error?.message ?? error);
        res.status(502).json({ error: "BVG-Suche nicht erreichbar" });
      }
    });

    app.put("/api/commute/people/:name", (req: Request, res: Response): any => {
      const name = Array.isArray(req.params.name) ? req.params.name[0] : req.params.name;
      if (!tasksStore.read().persons.includes(name)) {
        return res.status(404).json({ error: `unbekannte Person: ${name}` });
      }
      try {
        commuteStore.setPerson(name, req.body?.target ?? null, req.body?.school);
        res.json(commuteState());
      } catch (error) {
        return commuteError(res, error);
      }
    });

    // choosing an on-demand destination shows it at once and keeps it
    // until someone picks something else (#110 Q6, no timer)
    app.post("/api/commute/go", async (req: Request, res: Response): Promise<any> => {
      try {
        commuteStore.setOnDemand(req.body?.target);
      } catch (error) {
        return commuteError(res, error);
      }
      // a running commute module only re-reads its destination on the
      // next minute: flip briefly so the new one shows at once
      if (this.serviceManager.activeModule === "commute") {
        await this.serviceManager.runService("DisplayService", "status");
      }
      const ok = await this.serviceManager.runService("DisplayService", "commute");
      if (!ok) {
        return res.status(500).json({ error: "failed to start service: commute" });
      }
      res.json(commuteState());
    });

    // Video links (#75): the last 5 played links live in data/ (shared by
    // web, iOS and the menu bar app); deploy-excluded like the other stores
    const recentFile = path.resolve(import.meta.dirname, "..", "..", "..", "..", "data", "video-links.json");
    const readRecent = (): string[] => {
      try {
        const list = JSON.parse(fs.readFileSync(recentFile, "utf8"));
        return Array.isArray(list) ? list.filter((u) => typeof u === "string") : [];
      } catch {
        return [];
      }
    };
    app.get("/api/video", (req: Request, res: Response) => {
      res.json({ recent: readRecent() });
    });
    // { url }: checks the link first (the old module keeps running), then
    // plays it once and returns to the previous module at its end
    app.post("/api/video", async (req: Request, res: Response): Promise<any> => {
      const url = parseVideoUrl(req.body?.url);
      if (!url) {
        return res.status(400).json({ error: "Nur http(s)-Links" });
      }
      const probe = await probeVideoUrl(url);
      if (!probe.ok) {
        return res.status(422).json({ error: probe.error });
      }
      const ok = await this.serviceManager.runService("VideoService", toModuleToken(url), {
        returnAfter: true,
      });
      if (!ok) {
        return res.status(500).json({ error: "Video konnte nicht starten" });
      }
      const recent = pushRecent(readRecent(), url);
      try {
        fs.mkdirSync(path.dirname(recentFile), { recursive: true });
        fs.writeFileSync(recentFile, JSON.stringify(recent, null, 2));
      } catch (e) {
        console.error("video-links.json not writable:", e);
      }
      res.json({ service: "video", url, recent });
    });
    // Nextcloud videos (#75): list, previews and streams are proxied with
    // the app password from .env - it never reaches a client or the
    // video-viewer's argv. Unconfigured: { configured: false }.
    const nextcloud = nextcloudConfig();
    /** Proxies a Nextcloud GET, forwarding Range so MP4 seeking works. */
    const proxy = async (req: Request, res: Response, url: string, cacheSeconds = 0) => {
      const headers: Record<string, string> = { Authorization: authHeader(nextcloud!) };
      if (req.headers.range) headers.Range = req.headers.range;
      try {
        const upstream = await fetch(url, { headers });
        res.status(upstream.status);
        // cache only real answers: a 404 from before the previews existed
        // must not stick in the browser
        res.setHeader("Cache-Control", upstream.ok && cacheSeconds ? `max-age=${cacheSeconds}` : "no-store");
        for (const h of ["content-type", "content-length", "content-range", "accept-ranges", "last-modified"]) {
          const v = upstream.headers.get(h);
          if (v) res.setHeader(h, v);
        }
        if (!upstream.body) return res.end();
        Readable.fromWeb(upstream.body as any).on("error", () => res.end()).pipe(res);
      } catch {
        res.status(502).end();
      }
    };
    app.get("/api/nextcloud/videos", async (req: Request, res: Response): Promise<any> => {
      if (!nextcloud) return res.json({ configured: false, videos: [] });
      try {
        const answer = await fetch(folderUrl(nextcloud), {
          method: "PROPFIND",
          headers: { Authorization: authHeader(nextcloud), Depth: "1", "Content-Type": "application/xml" },
          body: PROPFIND_BODY,
          signal: AbortSignal.timeout(10000),
        });
        if (!answer.ok) {
          return res.status(502).json({ error: `Nextcloud antwortet mit ${answer.status}` });
        }
        res.json({ configured: true, videos: parsePropfind(await answer.text()) });
      } catch {
        res.status(502).json({ error: "Nextcloud nicht erreichbar" });
      }
    });
    app.get("/api/nextcloud/preview/:fileId", async (req: Request, res: Response): Promise<any> => {
      const fileId = String(req.params.fileId);
      if (!nextcloud || !/^\d+$/.test(fileId)) return res.status(404).end();
      await proxy(req, res, previewUrl(nextcloud, fileId), 86400);
    });
    app.get("/api/nextcloud/stream/:name", async (req: Request, res: Response): Promise<any> => {
      const name = String(req.params.name);
      if (!nextcloud || !isPlainName(name)) return res.status(404).end();
      await proxy(req, res, req.query.prepared ? preparedUrl(nextcloud, name) : fileUrl(nextcloud, name));
    });
    // { name }: plays a file of the folder through the local stream proxy,
    // then returns to the previous module like a video link
    app.post("/api/nextcloud/play", async (req: Request, res: Response): Promise<any> => {
      const name = req.body?.name;
      if (!nextcloud) return res.status(404).json({ error: "Nextcloud ist nicht eingerichtet" });
      if (!isPlainName(name)) return res.status(400).json({ error: "Ungültiger Dateiname" });
      // the 192x128 copy from Public/uschi when it exists: the Pi decodes
      // almost nothing (deploy/nextcloud/uschi-transcode.sh)
      let prepared = false;
      try {
        const head = await fetch(preparedUrl(nextcloud, name), {
          method: "HEAD",
          headers: { Authorization: authHeader(nextcloud) },
          signal: AbortSignal.timeout(5000),
        });
        prepared = head.ok;
      } catch {
        prepared = false;
      }
      const local = `http://127.0.0.1:${port}/api/nextcloud/stream/${encodeURIComponent(name)}${prepared ? "?prepared=1" : ""}`;
      const ok = await this.serviceManager.runService("VideoService", toModuleToken(local), {
        returnAfter: true,
      });
      if (!ok) return res.status(500).json({ error: "Video konnte nicht starten" });
      res.json({ service: "video", name, prepared });
    });
    app.post("/api/video/stop", async (req: Request, res: Response) => {
      await this.serviceManager.stopVideo();
      res.json({ stopped: true });
    });

    app.post("/message", (req: Request, res: Response): any => {
      const data = req.body;
      console.log("Got Message:", data);

      if (!this.serviceManager.activeService) {
        return res.status(409).json({ error: "no active service" });
      }
      const delivered = this.serviceManager.activeService.send(data);
      res.json({ ...data, delivered });
    });

    // ---- pixelgifs: the giphy search term (issue #27) ----
    // The query is persisted next to tasks.json (data/ is deploy-excluded);
    // the display child reads the same file on start, the env default is
    // the fallback for both sides.
    const queryStoreFile = path.resolve(import.meta.dirname, "..", "..", "..", "..", "data", "pixelgifs-query.json");
    // sync file access like the tasks store: the queries are one-liners
    const readGifQuery = (): string | null => {
      try {
        const query = JSON.parse(fs.readFileSync(queryStoreFile, "utf8"))?.query;
        return typeof query === "string" && query.trim() ? query.trim() : null;
      } catch {
        return null;
      }
    };

    app.get("/pixelgifs/query", (req: Request, res: Response) => {
      res.json({ query: readGifQuery() ?? process.env.GIPHY_QUERY ?? "pixel art" });
    });

    app.post("/pixelgifs/query", async (req: Request, res: Response): Promise<any> => {
      const query = String(req.body?.query ?? "").trim();
      if (!query) {
        return res.status(400).json({ error: "empty query" });
      }
      try {
        fs.mkdirSync(path.dirname(queryStoreFile), { recursive: true });
        fs.writeFileSync(queryStoreFile, JSON.stringify({ query }, null, 2));
      } catch (error: any) {
        return res.status(500).json({ error: `could not persist query: ${error?.message ?? error}` });
      }
      // searching means showing: persisting the query starts the module,
      // the respawned display child picks the fresh query file up
      const ok = await this.serviceManager.runService("DisplayService", "pixelgifs");
      if (!ok) {
        return res.status(500).json({ error: "failed to start service: pixelgifs" });
      }
      res.json({ query, started: true });
    });

    // ---- custom huds (#58): CRUD + the startup display ----
    // data/huds.json, deploy-excluded; the display child builds hud/<id>
    // rotations from it at activation. A corrupt file is never wiped:
    // reads report the error, the built-in hud stays the fallback.
    const hudError = (res: Response, error: unknown) => {
      if (error instanceof ValidationError) {
        return res.status(400).json({ error: error.message });
      }
      console.error("[huds] store failed:", error);
      return res.status(500).json({ error: "huds store failed" });
    };

    app.get("/api/huds", (req: Request, res: Response) => {
      try {
        const data = hudsStore.read();
        res.json({ startup: data.startup ?? null, huds: data.huds });
      } catch (error) {
        console.error("[huds] file unreadable:", error);
        res.status(500).json({ error: "huds file unreadable" });
      }
    });

    app.post("/api/huds", (req: Request, res: Response): any => {
      try {
        res.status(201).json(hudsStore.create(req.body as HudInput));
      } catch (error) {
        return hudError(res, error);
      }
    });

    app.put("/api/huds/:id", (req: Request, res: Response): any => {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      if (!isValidHudId(id)) {
        return res.status(400).json({ error: "invalid hud id" });
      }
      try {
        if (!hudsStore.find(id)) {
          return res.status(404).json({ error: `unknown hud: ${id}` });
        }
        res.json(hudsStore.update(id, req.body as HudInput));
      } catch (error) {
        return hudError(res, error);
      }
    });

    app.delete("/api/huds/:id", (req: Request, res: Response): any => {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      if (!isValidHudId(id)) {
        return res.status(400).json({ error: "invalid hud id" });
      }
      try {
        hudsStore.remove(id);
        res.json({ deleted: id });
      } catch (error) {
        return hudError(res, error);
      }
    });

    app.put("/api/startup", (req: Request, res: Response): any => {
      const route = req.body?.route;
      // an empty route clears the choice: START_SERVICE decides again
      if (route === null || route === undefined || route === "") {
        try {
          hudsStore.setStartup(undefined);
          return res.json({ startup: null });
        } catch (error) {
          return hudError(res, error);
        }
      }
      if (typeof route !== "string" || !knownRoutes().includes(route)) {
        return res.status(400).json({ error: `unknown route: ${route}` });
      }
      try {
        hudsStore.setStartup(route);
        res.json({ startup: route });
      } catch (error) {
        return hudError(res, error);
      }
    });

    // ---- watchfaces: the clock face (issue #28) ----
    // Same pattern as the gif query: persisted in data/ (deploy-excluded),
    // the display child reads the file on start; choosing a face shows it.
    const watchfaceFile = path.resolve(import.meta.dirname, "..", "..", "..", "..", "data", "watchface.json");
    const WATCHFACES = ["digital", "analog", "binary"];
    const readWatchface = (): string | null => {
      try {
        const face = JSON.parse(fs.readFileSync(watchfaceFile, "utf8"))?.watchface;
        const value = typeof face === "string" ? face.trim().toLowerCase() : "";
        return WATCHFACES.includes(value) ? value : null;
      } catch {
        return null;
      }
    };

    app.get("/watchface", (req: Request, res: Response) => {
      res.json({ watchface: readWatchface() ?? process.env.WATCHFACE ?? "digital" });
    });

    app.post("/watchface", async (req: Request, res: Response): Promise<any> => {
      const face = String(req.body?.watchface ?? "").trim().toLowerCase();
      if (!WATCHFACES.includes(face)) {
        return res.status(400).json({ error: `unknown watchface: ${face}` });
      }
      try {
        fs.mkdirSync(path.dirname(watchfaceFile), { recursive: true });
        fs.writeFileSync(watchfaceFile, JSON.stringify({ watchface: face }, null, 2));
      } catch (error: any) {
        return res
          .status(500)
          .json({ error: `could not persist watchface: ${error?.message ?? error}` });
      }
      // choosing a face means showing it: a running watchfaces module
      // re-reads the file on its next frame (seamless switch), runService
      // starts it when another module is active
      const ok = await this.serviceManager.runService("DisplayService", "watchfaces");
      if (!ok) {
        return res.status(500).json({ error: "failed to start service: watchfaces" });
      }
      res.json({ watchface: face, started: true });
    });

    // ---- tasks: family chores + personal todo lists (JSON file, no DB) ----
    // data/ is deploy-excluded: the file is mutated at runtime on the Pi.
    // import.meta.dirname at runtime: Uschi/dist/commands/webserver -> up 4 = repo root
    const tasksStore = new TasksStore(
      path.resolve(import.meta.dirname, "..", "..", "..", "..", "data", "tasks.json")
    );

    app.get("/api/tasks", (req: Request, res: Response) => {
      res.json({ ...tasksStore.read(), kids: CHORE_KIDS });
    });

    // ---- status: version + system snapshot (issue #44) ----
    // The single source of truth for every frontend's version display
    // (ADR-0004); guarded reads, the endpoint never throws.
    app.get("/api/status", (req: Request, res: Response) => {
      res.json(readSystemStatus());
    });

    app.put("/api/tasks/chores", (req: Request, res: Response): any => {
      try {
        res.json(tasksStore.saveChores(req.body ?? {}));
      } catch (error: any) {
        return res.status(400).json({ error: error?.message ?? "invalid chores" });
      }
    });

    app.post("/api/tasks/chores/newweek", (req: Request, res: Response) => {
      res.json(tasksStore.clearChores());
    });

    app.put("/api/tasks/monthly", (req: Request, res: Response): any => {
      try {
        res.json(tasksStore.saveMonthly(req.body ?? {}));
      } catch (error: any) {
        return res.status(400).json({ error: error?.message ?? "invalid monthly data" });
      }
    });

    app.post("/api/tasks/monthly/newmonth", (req: Request, res: Response) => {
      res.json(tasksStore.newMonth());
    });

    app.post("/api/todos/:person", (req: Request, res: Response): any => {
      const person = Array.isArray(req.params.person) ? req.params.person[0] : req.params.person;
      const roster = tasksStore.read().persons;
      if (!roster.includes(person)) {
        return res.status(404).json({ error: `unknown person: ${person}` });
      }
      try {
        res.json(tasksStore.addTodo(person, String(req.body?.text ?? "")));
      } catch (error: any) {
        return res.status(400).json({ error: error?.message ?? "invalid todo" });
      }
    });

    app.patch("/api/todos/:person/:id", (req: Request, res: Response): any => {
      const person = Array.isArray(req.params.person) ? req.params.person[0] : req.params.person;
      const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      try {
        res.json(tasksStore.toggleTodo(person, Number(rawId)));
      } catch (error: any) {
        return res.status(404).json({ error: error?.message ?? "todo not found" });
      }
    });

    app.post("/api/todos/:person/cleanup", (req: Request, res: Response): any => {
      const person = Array.isArray(req.params.person) ? req.params.person[0] : req.params.person;
      res.json(tasksStore.cleanupTodos(person));
    });

    // ---- voice loop (#2): TTS, STT, fast path + LLM tool calling ----
    // Audio only over a USB card: the onboard audio stays off (ADR-0011).
    // Every route answers JSON and never throws - a failing Mistral call or
    // a missing card is reported, the webserver keeps running (#14).
    const showBanner = (lines: BannerLine[], seconds = 12, meter = false): boolean =>
      this.serviceManager.activeService?.send({ type: "banner", lines, seconds, meter }) ?? false;
    const voiceHost: ToolHost = {
      routes: () => [...Object.keys(SERVICES), ...commuteRoutes()],
      startService: async (route) => {
        if (route === "off") {
          this.serviceManager.stopAll();
          return true;
        }
        if (route.startsWith("commute/")) {
          return commuteRoutes().includes(route) && this.serviceManager.runService("DisplayService", route);
        }
        const entry = SERVICES[route];
        if (!entry) {
          return false;
        }
        const [serviceName, module] = entry.split(":");
        return this.serviceManager.runService(serviceName, module);
      },
      persons: () => tasksStore.read().persons,
      listTodos: (person) => tasksStore.read().todos[person] ?? [],
      addTodo: (person, text) => {
        const list = tasksStore.addTodo(person, text).todos[person] ?? [];
        return list[list.length - 1];
      },
      completeTodo: (person, id) => {
        const todo = (tasksStore.read().todos[person] ?? []).find((t) => t.id === id);
        if (!todo) {
          throw new Error(`no todo ${id} for ${person}`);
        }
        if (!todo.done) {
          tasksStore.toggleTodo(person, id);
        }
        return { id: todo.id, text: todo.text };
      },
      status: () => {
        const status = readSystemStatus() as unknown as Record<string, unknown>;
        // the LLM needs no token counters or node internals
        const { mistralTokensToday, mistralTokensTotal, ...rest } = status;
        return rest;
      },
      sendMessage: (text) => showBanner([{ text, color: 0xffffff }], 20),
    };
    const mistralVoice = new MistralVoice();
    const speaker = new Speaker({
      device: () => playbackDevice(),
      // data/ is deploy-excluded and not in git: the sound is a local file
      chime: path.resolve(import.meta.dirname, "..", "..", "..", "..", "data", "chime.wav"),
    });
    const voice = new VoiceService({
      mistral: mistralVoice,
      assistant: new VoiceAssistant(mistralVoice, voiceHost),
      speaker,
      showBanner: (lines) => showBanner(lines),
    });
    // the mic process: off after every start, the frontends switch it on;
    // USCHI_VOICE=off keeps the mic closed for good
    const voiceChild = new VoiceChild();
    const voiceSettings = new VoiceSettings(VOICE_SETTINGS_FILE);
    const ears = new Ears();
    const listening = (): boolean => voiceChild.running() && !voiceSettings.muted() && ears.listening();
    // the dot in the panel's header; repeated because a respawned display
    // child (off, video, crash) starts without knowing the state
    const sendEars = (): void => {
      const display = this.serviceManager.activeService;
      if (display?.name === "DisplayService" && display.running) {
        display.send({ type: "ears", listening: listening() });
      }
    };
    setInterval(sendEars, 2000);
    const startMic = (): void => {
      if (process.env.USCHI_VOICE !== "off" && captureDevice()) {
        voiceChild.start();
      }
    };
    if (process.env.USCHI_VOICE === "off") {
      console.log("[voice] mic process disabled (USCHI_VOICE=off)");
    } else if (!captureDevice()) {
      console.log("[voice] no USB sound card: mic process not started");
    } else {
      console.log("[voice] mic is off until someone switches it on");
    }

    const flag = (value: unknown) => value === "1" || value === "true";

    const voiceStatus = () => ({
      configured: mistralVoice.configured(),
      playbackDevice: playbackDevice(),
      captureDevice: captureDevice(),
      micProcess: voiceChild.running() && !voiceSettings.muted(),
      muted: voiceSettings.muted(),
      /** the wake word is active: "Hey Uschi" works right now */
      listening: listening(),
      /** 1 (only loud calls) to 10 (also quiet ones) */
      sensitivity: voiceSettings.sensitivity(),
      wakeword: process.env.USCHI_WAKEWORD_MODEL || null,
      chattiness: chattinessFrom(process.env.USCHI_CHATTY),
      queued: speaker.queued(),
      /** she talks (or just did): the mic process ignores wake words */
      speaking: speaker.speaking(),
    });
    app.get("/api/voice", (req: Request, res: Response) => {
      res.json(voiceStatus());
    });

    // "nicht zuhören": muting ends the mic process, the Pi's mic is closed
    app.post("/api/voice/mute", async (req: Request, res: Response): Promise<any> => {
      const muted = req.body?.muted;
      if (typeof muted !== "boolean") {
        return res.status(400).json({ error: "muted must be true or false" });
      }
      voiceSettings.setMuted(muted);
      ears.report(false); // a fresh mic process reports when it is ready
      if (muted) {
        voiceChild.stop();
        // "off" is only answered once the system reports the mic closed
        if (!(await waitForMicClosed()) && voiceSettings.muted()) {
          voiceSettings.setMuted(false); // the switch stays on
          console.error("[voice] the mic is still open after switching it off");
          return res.status(500).json({
            ...voiceStatus(),
            error: "Das Mikrofon ließ sich nicht ausschalten. Bitte ausstecken.",
          });
        }
      } else {
        startMic();
      }
      sendEars();
      console.log(`[voice] mic ${muted ? "muted" : "unmuted"}`);
      showBanner([{ text: muted ? "Ich höre nicht zu" : "Ich höre wieder zu", color: TRANSCRIPT_COLOR }], 5);
      res.json(voiceStatus());
    });

    // how easily "Hey Uschi" wakes her; the mic process reads it per wake word
    app.post("/api/voice/sensitivity", (req: Request, res: Response): any => {
      const sensitivity = req.body?.sensitivity;
      if (!validSensitivity(sensitivity)) {
        return res.status(400).json({ error: "sensitivity must be a whole number from 1 to 10" });
      }
      try {
        voiceSettings.setSensitivity(sensitivity);
      } catch (error: any) {
        const failure = `could not persist the sensitivity: ${error?.message ?? error}`;
        console.error(`[voice] ${failure}`);
        return res.status(500).json({ ...voiceStatus(), error: failure });
      }
      console.log(`[voice] sensitivity ${sensitivity}`);
      res.json(voiceStatus());
    });

    app.post("/api/say", async (req: Request, res: Response): Promise<any> => {
      const text = String(req.body?.text ?? "").trim();
      if (!text) {
        return res.status(400).json({ error: "empty text" });
      }
      const result = await voice.say(text, { wait: flag(req.query.wait) });
      res.status(result.spoken ? 200 : 503).json({ text, ...result });
    });

    // typed command: the same router as speech, without STT
    app.post("/api/voice/text", async (req: Request, res: Response): Promise<any> => {
      const text = String(req.body?.text ?? "").trim();
      if (!text) {
        return res.status(400).json({ error: "empty text" });
      }
      res.json(await voice.handleText(text, { wait: flag(req.query.wait) }));
    });

    // recorded audio (browser push-to-talk, file upload, the Pi's mic process)
    app.post(
      "/api/voice",
      express.raw({
        type: ["audio/*", "video/webm", "application/octet-stream"],
        limit: "15mb",
      }),
      async (req: Request, res: Response): Promise<any> => {
        const audio = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        if (!audio.length) {
          return res.status(400).json({ error: "send the recording as the raw body (Content-Type audio/*)" });
        }
        const result = await voice.handleAudio(audio, req.headers["content-type"], {
          wait: flag(req.query.wait),
        });
        res.status(result.error && !result.transcript ? 502 : 200).json(result);
      }
    );

    // the mic process's own notices ("Ich höre zu", "Kein Mikrofon");
    // "listening" carries a level bar and stays until the mic process
    // clears it at the end of the recording (15 s only as a safety net)
    app.post("/api/voice/banner", (req: Request, res: Response) => {
      const text = String(req.body?.text ?? "");
      const kind = String(req.body?.kind ?? "");
      const shown =
        kind === "clear" || !text
          ? (this.serviceManager.activeService?.send({ type: "banner", lines: [], seconds: 0 }) ?? false)
          : kind === "listening"
            ? showBanner([{ text, color: TRANSCRIPT_COLOR }], 15, true)
            : showBanner([{ text, color: kind === "error" ? ERROR_COLOR : TRANSCRIPT_COLOR }], kind === "error" ? 8 : 12);
      res.json({ shown });
    });

    // the mic process while it records: the live level (0..1) for the bar
    app.post("/api/voice/level", (req: Request, res: Response) => {
      const level = Number(req.body?.level);
      const shown = Number.isFinite(level)
        ? (this.serviceManager.activeService?.send({ type: "level", level: Math.min(Math.max(level, 0), 1) }) ?? false)
        : false;
      res.json({ shown });
    });

    // the mic process: "Hey Uschi" was heard; answers when the chime has played
    app.post("/api/voice/chime", async (req: Request, res: Response) => {
      await speaker.chime();
      res.json({ done: true });
    });

    // the mic process: is the wake word active?
    app.post("/api/voice/ears", (req: Request, res: Response) => {
      ears.report(req.body?.listening === true);
      sendEars();
      res.json({ listening: listening() });
    });

    // push-to-talk on the Pi: the mic process records one utterance
    app.post("/api/listen", (req: Request, res: Response): any => {
      if (voiceSettings.muted()) {
        return res.status(409).json({ error: "Zuhören ist ausgeschaltet" });
      }
      if (!voiceChild.running()) {
        return res.status(409).json({ error: "mic process not running (no USB card or USCHI_VOICE=off)" });
      }
      res.json({ listening: voiceChild.listen() });
    });

    const server = app.listen(port, () => {
      console.log(`[server]: Server is running at http://localhost:${port}`);
    });
    server.on("error", (err: Error) => {
      console.error(`[server]: could not listen on port ${port}: ${err.message}`);
      // exit non-zero: systemd reports the failure instead of an uncaught throw
      process.exit(1);
    });

    const io = new Server(server, {
      cors: {
        // same policy as the express cors middleware above
        origin: corsOrigin ?? false,
        methods: ["GET", "POST"],
      },
    });

    io.on("connection", (socket: any) => {
      console.log("a user connected");
      socket.on("data", (data: any) => {
        console.log("Uschi-Webserver received data", data);
        if (this.serviceManager.activeService) {
          this.serviceManager.activeService.send(data);
        }
      });
    });
  }
}
