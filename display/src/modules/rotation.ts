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
   * The frame rate of the child that is on screen right now (the school
   * rotation hosts an animated gif child); static children keep the 1Hz
   * default. Mirrors the wall-clock index math of draw().
   */
  preferredFrameMs(): number {
    if (this.startedAt === null) {
      return 1000;
    }
    const index =
      Math.floor((Date.now() - this.startedAt) / this.switchAfterMs) % this.children.length;
    const child = this.children[index] as { preferredFrameMs?: () => number };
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
    const index =
      Math.floor((now - this.startedAt) / this.switchAfterMs) % this.children.length;
    this.children[index].draw(renderer, area);
  }
}
