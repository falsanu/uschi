import { Module, Renderer, DrawArea } from "@uschi/renderer";

/**
 * The rotation: cycles through child modules, exactly like the GUI-era
 * content rotation. Children all fetch concurrently from their
 * start(); the rotation only decides who gets to draw.
 */

/**
 * A rotation slot: the module plus its own duration in seconds (#58) -
 * e.g. school 10 s, washing 3 s in a custom HUD. Modules passed bare
 * (the school/soccer rotations) share one duration, the constructor's
 * secondsPerModule.
 */
export interface RotationChild {
  module: Module;
  seconds: number;
}

export class RotationModule implements Module {
  readonly name: string;
  private children: RotationChild[];
  private startedAt: number | null = null;

  constructor(name: string, children: (Module | RotationChild)[], secondsPerModule = 5) {
    if (!children.length) {
      throw new Error("RotationModule needs at least one child module");
    }
    // bare Module or {module, seconds} slot - a Module never carries a
    // seconds field, the duck typing is safe
    this.children = children.map((child) =>
      "seconds" in (child as RotationChild) && (child as RotationChild).module
        ? (child as RotationChild)
        : { module: child as Module, seconds: secondsPerModule }
    );
    this.name = name;
  }

  async start(): Promise<void> {
    this.startedAt = null;
    for (const child of this.children) {
      try {
        await child.module.start();
      } catch (error: any) {
        // a child that fails to start must never take the rotation down
        console.error(`[Rotation] ${child.module.name} failed to start:`, error?.message ?? error);
      }
    }
  }

  stop(): void {
    for (const child of this.children) {
      child.module.stop?.();
    }
  }

  getChildren(): Module[] {
    return this.children.map((child) => child.module);
  }

  /**
   * The children the rotation currently cycles through: every child is
   * active by default; a child can opt out at runtime via active()
   * (ADR-0006, e.g. Spotify with nothing playing). When every child is
   * inactive the first one still shows - the panel never goes blank
   * because of a child's runtime state.
   */
  private currentChildren(): RotationChild[] {
    const active = this.children.filter((child) =>
      typeof child.module.active === "function" ? child.module.active() : true
    );
    return active.length ? active : this.children.slice(0, 1);
  }

  /**
   * The child that owns the slot at the given wall-clock time. Slots
   * follow the per-child durations: a 3 s washing between two 10 s
   * children keeps its 3 s window (ADR-0002: wall clock, never frames).
   */
  private childAt(now: number): RotationChild {
    const children = this.currentChildren();
    const cycle = children.reduce((total, child) => total + child.seconds * 1000, 0);
    let elapsed = Math.max(0, now - (this.startedAt ?? now)) % cycle;
    for (const child of children) {
      if (elapsed < child.seconds * 1000) {
        return child;
      }
      elapsed -= child.seconds * 1000;
    }
    return children[children.length - 1]; // rounding guard
  }

  draw(renderer: Renderer, area: DrawArea): void {
    // wall-clock switching: modules draw at different frame rates (the
    // footer ticker lifts a module to 100 ms), so frames cannot be the
    // unit of time
    const now = Date.now();
    if (this.startedAt === null) {
      this.startedAt = now;
    }
    this.childAt(now).module.draw(renderer, area);
  }

  /**
   * The frame rate of the child that is on screen right now (the school
   * rotation hosts an animated gif child); static children keep the 1Hz
   * default. Mirrors the wall-clock windows of draw().
   */
  preferredFrameMs(): number {
    if (this.startedAt === null) {
      return 1000;
    }
    const child = this.childAt(Date.now()).module as { preferredFrameMs?: () => number };
    return typeof child.preferredFrameMs === "function" ? child.preferredFrameMs() : 1000;
  }
}
