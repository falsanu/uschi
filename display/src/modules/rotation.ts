import { Module, Renderer, DrawArea } from "@uschi/renderer";

/**
 * The rotation: cycles through child modules, exactly like the GUI-era
 * content rotation (5 seconds each). Children all fetch concurrently
 * from their start(); the rotation only decides who gets to draw.
 */
export class RotationModule implements Module {
  readonly name: string;
  private children: Module[];
  private drawCount = 0;
  private readonly drawsPerModule: number;

  constructor(name: string, children: Module[], secondsPerModule = 5) {
    if (!children.length) {
      throw new Error("RotationModule needs at least one child module");
    }
    this.name = name;
    this.children = children;
    this.drawsPerModule = secondsPerModule;
  }

  async start(): Promise<void> {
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

  draw(renderer: Renderer, area: DrawArea): void {
    this.drawCount++;
    const index =
      Math.floor((this.drawCount - 1) / this.drawsPerModule) % this.children.length;
    this.children[index].draw(renderer, area);
  }
}
