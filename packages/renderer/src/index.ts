/**
 * The Renderer is the single drawing surface every Module draws against.
 * The same interface is implemented by the real LED matrix (see ./real)
 * and by the in-memory fake used in tests (see ./memory).
 */

/** Minimal font surface the drawing code needs. */
export interface FontInstance {
  stringWidth(text: string): number;
  height(): number;
}

/** Rectangle the Display grants a Module for its content. */
export interface DrawArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * A Module is one display feature (School, Weather, Draw, ...).
 * start() is called before the first draw; stop() (optional) when the
 * module is replaced - clear timers there.
 */
export interface Module {
  name: string;
  start(): void | Promise<void>;
  stop?(): void;
  draw(renderer: Renderer, area: DrawArea): void;
  /**
   * Whether the module currently has something to show. A rotation
   * skips inactive children (ADR-0006); modules without the method are
   * always active. Only runtime state belongs here - a module that is
   * never meant to rotate simply never joins one.
   */
  active?(): boolean;
}

/** Drives the frame loop. The real clock follows the matrix sync; the fake ticks manually. */
export interface FrameClock {
  start(onFrame: () => void): void;
  stop(): void;
}

export interface Renderer {
  width(): number;
  height(): number;
  clear(): Renderer;
  brightness(value: number): Renderer;
  fgColor(color: number): Renderer;
  bgColor(color: number): Renderer;
  readFgColor(): number;
  font(font: FontInstance): Renderer;
  drawText(text: string, x: number, y: number): Renderer;
  drawLine(x0: number, y0: number, x1: number, y1: number): Renderer;
  drawRect(x: number, y: number, width: number, height: number): Renderer;
  drawCircle(x: number, y: number, radius: number): Renderer;
  fill(): Renderer;
  setPixel(x: number, y: number): Renderer;
  sync(): void;
}

export { MemoryRenderer, ManualClock } from "./memory.js";
