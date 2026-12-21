import { Module, Renderer, FontInstance } from "@uschi/renderer";
import { STATUS_REFRESH_MS } from "./modules/statusfooter.js";

/**
 * The module dispatcher (ADR-0008): the display child hosts every module
 * in one process. The parent switches modules with {type:"switch",
 * module:"<name>"} over the IPC channel; the dispatcher stops the outgoing
 * module, activates the incoming one (lazy instantiation, cached for the
 * child's lifetime) and re-evaluates everything the frame loop derives
 * from the active module: FRAME_MS, CONTENT_PADDING and the footer
 * configuration. RotationModule proved the in-process switching pattern;
 * this is the same lifecycle for whole routes.
 */

/** A Module that receives messages from the parent over the IPC channel. */
export interface InteractiveModule extends Module {
  onMessage(message: any): void;
}

/**
 * A Module that owns the reserved footer strip for its route: its
 * drawFooter is called only when no news ticker is configured for the
 * module (NEWS_FOOTER_<MODULE> / KIDSNEWS_FOOTER_<MODULE> always win -
 * the ticker pattern).
 */
export interface FooterStripModule extends Module {
  drawFooter(renderer: Renderer, x: number, y: number, width: number): void;
}

/** The parent's switch request (ADR-0008): {type:"switch", module:"<name>"}. */
export interface SwitchMessage {
  type: "switch";
  module: string;
}

/** The footer ticker surface the dispatcher needs (FooterTickerWidget shape). */
export interface FooterWidget {
  start(rssUrl: string): Promise<void>;
  startWithProvider(
    provider: () => Promise<{ source: string; headlines: string[] }>,
    refreshMs?: number
  ): Promise<void>;
  stop(): void;
  draw(renderer: Renderer, x: number, y: number, width: number): void;
  preferredFrameMs(): number;
}

/** The kids news service surface a kids footer needs (KidsNewsService shape). */
export interface KidsFooterService {
  start(): Promise<void>;
  stop(): void;
  headlines(max?: number): { title: string; teaser?: string }[];
}

/** The status footer service surface (StatusFooterService shape, #57). */
export interface StatusFooterService {
  start(): Promise<void>;
  stop(): void;
  band(): Promise<{ source: string; headlines: string[] }>;
}

/**
 * A module that owns the whole panel (lava, campfire - #68): the
 * dispatcher skips the header and the footer strip and grants the
 * full 192x128. Duck-typed like the footer strip module, so a module
 * simply sets `fullPanel = true`.
 */
export interface FullPanelModule {
  fullPanel: boolean;
}

/**
 * What the footer shows for a module: translated kids news, live status
 * one-liners (#57, falling through to the module's feed when idle), an
 * RSS feed, or nothing.
 */
export type FooterConfig =
  | { kind: "kids" }
  | { kind: "status"; sources: string[]; fallbackUrl?: string }
  | { kind: "feed"; url: string };

export const HEADER_HEIGHT = 24;
export const FOOTER_HEIGHT = 10;
const PADDING = 3;
const DEFAULT_PADDING = { top: PADDING, bottom: PADDING };
const DEFAULT_FRAME_MS = 1000;
/** Cap on the error line so a huge stack message cannot overflow the panel. */
const ERROR_LINE_MAX_CHARS = 80;

export interface DispatcherOptions {
  /** Module registry: one factory per route name (from buildRegistry()). */
  registry: Record<string, () => Module>;
  /**
   * Resolves a route name the registry does not know (dynamic routes,
   * `hud/<id>` - #58): returns the module factory or undefined. Called
   * on every activation of an unknown name, so a freshly written HUD
   * needs no child respawn.
   */
  resolveModule?(name: string): (() => Module) | undefined;
  /** Per-module content-area padding (CONTENT_PADDING). */
  contentPadding: Record<string, { top: number; bottom: number }>;
  /** Per-module base frame interval (FRAME_MS). */
  frameMs: Record<string, number>;
  /** Footer configuration for a module: kids news, status lines, a feed, or none. */
  footerFor(name: string): FooterConfig | undefined;
  /** Font for the error line shown when a frame throws. */
  errorFont: FontInstance;
  /** Creates the footer ticker widget for a footer activation. */
  createFooter(): FooterWidget;
  /** Creates the kids news service for a kids footer. */
  createKidsService(): KidsFooterService;
  /** Creates the status footer service for a status footer (#57). */
  createStatusService(sources: string[], fallbackUrl?: string): StatusFooterService;
  /** Chrome drawn every frame above the module content (the header). */
  header?: { draw(renderer: Renderer, frame: number): void; setListening?(listening: boolean): void };
  /**
   * The voice loop's overlay (#2): {type:"banner"} messages go here, on
   * every module, and it is drawn over the content area each frame.
   */
  banner?: {
    show(message: any): void;
    /** {type:"level"}: the live mic level for the banner's bar */
    setLevel?(message: any): void;
    /** a faster frame interval while the banner animates, null otherwise */
    preferredFrameMs?(): number | null;
    draw(renderer: Renderer, area: { x: number; y: number; width: number; height: number }): void;
  };
}

/** The active module plus everything derived from its route name. */
export interface ActiveModule {
  name: string;
  module: Module;
}

export class ModuleDispatcher {
  private options: DispatcherOptions;
  /** Lazy + cache: the first activation builds the instance, it stays for the child's lifetime. */
  private instances = new Map<string, Module>();
  /** One footer ticker per route name, kept like module instances (scroll offset survives). */
  private footers = new Map<string, FooterWidget>();
  /** One kids news service per kids-footer route, kept for its translation cache. */
  private kidsServices = new Map<string, KidsFooterService>();
  /** One status footer service per status-footer route (own clients, #57). */
  private statusServices = new Map<string, StatusFooterService>();
  private activeFooter: FooterWidget | null = null;
  private activeKidsService: KidsFooterService | null = null;
  private activeStatusService: StatusFooterService | null = null;
  private frame = 0;
  active: ActiveModule | null = null;

  constructor(options: DispatcherOptions) {
    this.options = options;
  }

  knownModules(): string[] {
    return Object.keys(this.options.registry);
  }

  /**
   * Activates a module: stops the outgoing module and its footer, then
   * lazy-instantiates and starts the incoming one. start() runs in the
   * background on a switch - the frame loop keeps drawing (from the
   * cache on a re-visit) while fresh data arrives; a boot may await it
   * so first light shows data, exactly like the old respawn behavior.
   */
  async activate(name: string, options: { awaitStart?: boolean } = {}): Promise<boolean> {
    const factory = this.options.registry[name] ?? this.options.resolveModule?.(name);
    if (!factory) {
      console.error(`Unknown module: ${name}. Known: ${this.knownModules().join(", ")}`);
      return false;
    }
    if (this.active?.name === name) {
      return true; // already on screen
    }

    // stop = pause: intervals off, no fetches, state kept for the next visit
    this.stopFooter();
    this.active?.module.stop?.();

    let module = this.instances.get(name);
    if (!module) {
      module = factory();
      this.instances.set(name, module);
    }
    this.active = { name, module };
    console.log(`[display] running module: ${module.name}`);

    const started = Promise.resolve(module.start()).catch((error) => {
      // guarded like the frame loop: a failing start darkens the module at worst
      console.error(`[display] module ${name} failed to start:`, error);
    });
    this.startFooter(name);
    if (options.awaitStart) {
      await started;
    }
    return true;
  }

  /**
   * Routes a parent message: switch requests change the active module,
   * everything else goes to the active module only, and only when it is
   * interactive (e.g. draw). A module that left the screen never hears
   * from the frontend again.
   */
  handleMessage(message: any): void {
    if (message?.type === "switch" && typeof message.module === "string") {
      void this.activate(message.module);
      return;
    }
    if (message?.type === "banner") {
      try {
        this.options.banner?.show(message);
      } catch (error) {
        console.error("[display] banner failed:", error);
      }
      return;
    }
    if (message?.type === "level") {
      this.options.banner?.setLevel?.(message);
      return;
    }
    if (message?.type === "ears") {
      // the voice loop (#2): wake word active or not, the dot in the header
      this.options.header?.setListening?.(message.listening === true);
      return;
    }
    const module = this.active?.module as InteractiveModule | undefined;
    if (module && typeof module.onMessage === "function") {
      try {
        module.onMessage(message);
      } catch (error) {
        console.error("[display] message handler failed:", error);
      }
    }
  }

  /** One frame: chrome, module content, footer - never throws (crash net #1). */
  drawFrame(renderer: Renderer): void {
    this.frame++;
    const active = this.active;
    if (!active) {
      return; // nothing activated yet: the panel stays dark
    }
    try {
      renderer.clear().brightness(20);
      // a full-panel module (#68) owns the whole area: no header, no
      // footer strip - mood light has no chrome
      const fullPanel = (active.module as unknown as FullPanelModule).fullPanel === true;
      if (!fullPanel) {
        this.options.header?.draw(renderer, this.frame);
      }
      const padding = this.options.contentPadding[active.name] ?? DEFAULT_PADDING;
      const area = fullPanel
        ? {
            x: 0,
            y: 0,
            width: renderer.width(),
            height: renderer.height(),
          }
        : {
            x: PADDING,
            y: HEADER_HEIGHT + padding.top,
            width: renderer.width() - 2 * PADDING,
            height:
              renderer.height() - FOOTER_HEIGHT - HEADER_HEIGHT - padding.top - padding.bottom,
          };
      active.module.draw(renderer, area);
      this.options.banner?.draw(renderer, area);
      if (fullPanel) {
        return; // no ticker, no drawFooter strip for the ambience module
      }
      // the footer ticker sits in the reserved 10 px strip below the module;
      // a module that owns the strip (status: the credits) gets it when no
      // ticker is configured for the route
      if (this.activeFooter) {
        this.activeFooter.draw(
          renderer,
          PADDING,
          renderer.height() - FOOTER_HEIGHT + 2,
          renderer.width() - 2 * PADDING
        );
      } else if (typeof (active.module as FooterStripModule).drawFooter === "function") {
        (active.module as FooterStripModule).drawFooter(
          renderer,
          PADDING,
          renderer.height() - FOOTER_HEIGHT + 2,
          renderer.width() - 2 * PADDING
        );
      }
    } catch (error) {
      this.drawErrorLine(renderer, error);
    }
  }

  /**
   * The frame interval for the current frame: the active module's base
   * rate (FRAME_MS), lifted by its preferredFrameMs() and the footer
   * ticker's floor. Re-evaluated every frame so a switch takes effect
   * on the very next one.
   */
  frameMs(): number {
    const active = this.active;
    if (!active) {
      return DEFAULT_FRAME_MS;
    }
    let ms = this.options.frameMs[active.name] ?? DEFAULT_FRAME_MS;
    const animated = active.module as { preferredFrameMs?: () => number };
    if (typeof animated.preferredFrameMs === "function") {
      try {
        ms = animated.preferredFrameMs();
      } catch (error) {
        console.error("[display] preferredFrameMs failed, keeping the base rate:", error);
      }
    }
    if (this.activeFooter) {
      ms = Math.min(ms, this.activeFooter.preferredFrameMs());
    }
    // the voice banner's level bar (#2) moves even on 1 Hz modules
    const bannerMs = this.options.banner?.preferredFrameMs?.() ?? null;
    if (bannerMs !== null) {
      ms = Math.min(ms, bannerMs);
    }
    // flicker-gate experiment knob: slow the whole frame loop down
    // (LED_FRAME_MS, 20-5000) without touching per-module rates
    const override = Number(process.env.LED_FRAME_MS);
    if (Number.isInteger(override) && override >= 20 && override <= 5000) {
      ms = Math.max(ms, override);
    }
    return ms;
  }

  /** Pauses everything: the footer(s) and the active module. */
  stop(): void {
    this.stopFooter();
    this.active?.module.stop?.();
    this.active = null;
  }

  private startFooter(name: string): void {
    const config = this.options.footerFor(name);
    if (!config) {
      return;
    }
    let footer = this.footers.get(name);
    if (!footer) {
      footer = this.options.createFooter();
      this.footers.set(name, footer);
    }
    this.activeFooter = footer;
    if (config.kind === "kids") {
      let service = this.kidsServices.get(name);
      if (!service) {
        service = this.options.createKidsService();
        this.kidsServices.set(name, service);
      }
      this.activeKidsService = service;
      // non-blocking on purpose: the footer stays dark until the first
      // headlines arrive - a slow kidsnews translation batch (Mistral,
      // tens of seconds on new articles) must not hold back the switch.
      // Both starts are guarded, they can never reject fatally.
      void service
        .start()
        .then(() =>
          footer!.startWithProvider(async () => ({
            source: "newsround",
            headlines: service!.headlines().map((entry) => entry.title),
          }))
        )
        .catch((error) => console.error("[display] kids footer failed to start:", error));
    } else if (config.kind === "status") {
      let service = this.statusServices.get(name);
      if (!service) {
        service = this.options.createStatusService(config.sources, config.fallbackUrl);
        this.statusServices.set(name, service);
      }
      this.activeStatusService = service;
      // non-blocking like the kids footer; the status provider refreshes
      // on a 1 s cadence so the countdown ticks live while the band runs
      void service
        .start()
        .then(() => footer!.startWithProvider(() => service!.band(), STATUS_REFRESH_MS))
        .catch((error) => console.error("[display] status footer failed to start:", error));
    } else {
      void footer.start(config.url).catch((error) =>
        console.error("[display] footer failed to start:", error)
      );
    }
  }

  private stopFooter(): void {
    // stop = pause: the widgets keep their band and offset, the services
    // keep their caches and clients; nothing fetches while paused
    if (this.activeFooter) {
      this.activeFooter.stop();
      this.activeFooter = null;
    }
    if (this.activeKidsService) {
      this.activeKidsService.stop();
      this.activeKidsService = null;
    }
    if (this.activeStatusService) {
      this.activeStatusService.stop();
      this.activeStatusService = null;
    }
  }

  /**
   * Crash net #1 (ADR-0008): a frame that throws shows an error line
   * instead of exiting the child. The host respawn is the last net.
   */
  private drawErrorLine(renderer: Renderer, error: unknown): void {
    console.error(`[display] frame of module ${this.active?.name} failed:`, error);
    try {
      const message = (error instanceof Error ? error.message : String(error)).slice(
        0,
        ERROR_LINE_MAX_CHARS
      );
      renderer.clear().brightness(20);
      this.options.header?.draw(renderer, this.frame);
      renderer
        .fgColor(0xff0000)
        .font(this.options.errorFont)
        .drawText(`Fehler: ${message}`, PADDING, HEADER_HEIGHT + PADDING);
    } catch (nested) {
      // even the error line must never take the frame loop down
      console.error("[display] drawing the error line failed:", nested);
    }
  }
}
