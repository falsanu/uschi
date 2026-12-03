import { Module, Renderer, DrawArea } from "@uschi/renderer";

/**
 * The rotation: cycles through child modules, exactly like the GUI-era
 * content rotation (5 seconds each). Children all fetch concurrently
 * from their start(); the rotation only decides who gets to draw.
 */
export class RotationModule implements Module {
  readonly name: string;
  private children: Module[];
  private startedAt: number | null = null;
  private readonly switchAfterMs: number;

  constructor(name: string, children: Module[], secondsPerModule = 5) {
    if (!children.length) {
      throw new Error("RotationModule needs at least one child module");
    }
    this.name = name;
    this.children = children;
    this.switchAfterMs = secondsPerModule * 1000;
  }

  async start(): Promise<void> {
    this.startedAt = null;
    for (const child of this.children) {
      try {
        await child.start();
      } catch (error: any) {
        // a child that fails to start must never take the rotation down
        console.error(`[Rotation] ${child.name} failed to start:`, error?.message ?? error);
      }
    }
  }

  stop(): void {
    for (const child of this.children) {
      child.stop?.();
    }
  }

  getChildren(): Module[] {
    return this.children;
  }

  /**
   * The children the rotation currently cycles through: every child is
   * active by default; a child can opt out at runtime via active()
   * (ADR-0006, e.g. Spotify with nothing playing). When every child is
   * inactive the first one still shows - the panel never goes blank
   * because of a child's runtime state.
   */
  private currentChildren(): Module[] {
    const active = this.children.filter((child) =>
      typeof child.active === "function" ? child.active() : true
    );
    return active.length ? active : this.children.slice(0, 1);
  }

  /** The child that owns the slot at the given wall-clock time. */
  private currentChild(now: number): Module {
    const children = this.currentChildren();
    const index = Math.floor((now - (this.startedAt ?? now)) / this.switchAfterMs) % children.length;
    return children[index];
  }

  /**
   * The frame rate of the child that is on screen right now (the school
   * rotation hosts an animated gif child); static children keep the 1Hz
   * default. Mirrors the wall-clock index math of draw().
   */
  preferredFrameMs(): number {
    if (this.startedAt === null) {
      return 1000;
    }
    const child = this.currentChild(Date.now()) as { preferredFrameMs?: () => number };
    return typeof child.preferredFrameMs === "function" ? child.preferredFrameMs() : 1000;
  }

  draw(renderer: Renderer, area: DrawArea): void {
    // wall-clock switching: modules draw at different frame rates (the
    // footer ticker lifts a module to 100 ms), so frames cannot be the
    // unit of time
    const now = Date.now();
    if (this.startedAt === null) {
      this.startedAt = now;
    }
    this.currentChild(now).draw(renderer, area);
  }
}
