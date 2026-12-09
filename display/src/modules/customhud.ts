import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";
import { RotationModule, RotationChild } from "./rotation.js";
import { HudEntry, clampSeconds } from "../huds.js";

/**
 * A custom HUD route (`hud/<id>`, issue #58): a rotation built from
 * data/huds.json at every activation - the composition is re-read in
 * start(), so edits from the web UI take effect on the next
 * activation even though the dispatcher caches the module instance
 * (ADR-0008). The children come from a buildChild callback the caller
 * provides: it knows the module registry, the catalog exclusions
 * (draw, video, screensaver, hud itself - a HUD must not recurse) and
 * the per-HUD child cache. Guarded like everything else (ADR-0001):
 * a missing file or an empty composition shows the idle line, the
 * display child never dies.
 */

export class CustomHudModule implements Module {
  readonly name: string;
  private inner: RotationModule | null = null;

  constructor(
    private id: string,
    private loadEntry: () => HudEntry | null,
    private buildChild: (moduleName: string) => Module | null,
    private smallFont: FontInstance
  ) {
    this.name = `hud/${id}`;
  }

  /**
   * Builds the rotation fresh on every activation: stop the old one,
   * re-read the file, drop what the builder rejects (unknown or not
   * rotatable modules) and start the children. An entry with zero
   * valid modules stays inner-less - draw() shows the idle line.
   */
  async start(): Promise<void> {
    this.stop();
    const entry = this.loadEntry();
    if (!entry) {
      console.warn(`[HUD ${this.id}] no definition found: showing the idle line`);
      return;
    }
    const children: RotationChild[] = [];
    for (const slot of entry.modules) {
      const child = this.buildChild(slot.module);
      if (!child) {
        console.warn(`[HUD ${entry.id}] module ${slot.module} is not rotatable, dropping it`);
        continue;
      }
      children.push({ module: child, seconds: clampSeconds(slot.seconds) });
    }
    if (!children.length) {
      console.warn(`[HUD ${entry.id}] has no rotatable modules: showing the idle line`);
      return;
    }
    this.inner = new RotationModule(this.name, children);
    await this.inner.start();
  }

  stop(): void {
    this.inner?.stop();
    this.inner = null;
  }

  /** The rotation; an empty/missing HUD keeps the panel alive with the idle line. */
  draw(renderer: Renderer, area: DrawArea): void {
    if (this.inner) {
      this.inner.draw(renderer, area);
      return;
    }
    const font = this.smallFont;
    renderer.font(font).fgColor(0xffffff);
    const text = `HUD ${this.id} • leer`;
    const x = area.x + Math.max(0, Math.floor((area.width - font.stringWidth(text)) / 2));
    const y = area.y + Math.max(0, Math.floor((area.height - font.height()) / 2));
    renderer.drawText(text, x, y);
  }

  preferredFrameMs(): number {
    return this.inner?.preferredFrameMs() ?? 1000;
  }
}
