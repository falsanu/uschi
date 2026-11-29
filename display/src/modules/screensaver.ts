import { Module, Renderer, DrawArea } from "@uschi/renderer";

/**
 * The screensaver: drifting colored bubbles over a dotted grid, ported
 * from the original ScreenSaver child. The original ran a 20 ms frame
 * loop; the display child uses the same interval for this module (see
 * the FRAME_MS map in index.ts).
 */

const FRAMES_PER_SECOND_TICK = 50; // ~1s of new-target rhythm at 20ms frames
const RESET_EVERY = 1000; // frames between grid resets (original runUntil)

/** s=100, l=50 HSL color as a number, like color.hsl(h, 100, 50).rgbNumber(). */
function hslColor(hue: number): number {
  const h = ((hue % 360) + 360) % 360;
  const segment = Math.floor(h / 60) % 6;
  const f = h / 60 - Math.floor(h / 60);
  // full chroma wheel: each channel is 1 or f-shaped
  const table = [
    [1, f, 0],
    [1 - f, 1, 0],
    [0, 1, f],
    [0, 1 - f, 1],
    [f, 0, 1],
    [1, 0, 1 - f],
  ][segment];
  const to255 = (v: number) => Math.round(v * 255);
  return (to255(table[0]) << 16) | (to255(table[1]) << 8) | to255(table[2]);
}

class Bubble {
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetX: number;
  targetY: number;
  color: number;
  private ticksUntilNewTarget: number;

  constructor(width: number, height: number) {
    this.x = Math.random() * width;
    this.y = Math.random() * height;
    const speed = Math.random() * 3;
    this.vx = Math.random() * speed;
    this.vy = Math.random() * speed;
    this.targetX = Math.random() * width;
    this.targetY = Math.random() * height;
    this.color = hslColor(Math.random() * 255);
    this.ticksUntilNewTarget = Math.floor(Math.random() * FRAMES_PER_SECOND_TICK);
  }

  newTarget(width: number, height: number): void {
    this.targetX = Math.random() * width;
    this.targetY = Math.random() * height;
  }

  update(width: number, height: number, frame: number): void {
    if (frame % FRAMES_PER_SECOND_TICK === this.ticksUntilNewTarget) {
      this.newTarget(width, height);
    }
    // steer towards the target (original: acc = normalize(target - pos) * 0.1)
    let ax = this.targetX - this.x;
    let ay = this.targetY - this.y;
    const mag = Math.sqrt(ax * ax + ay * ay) || 1;
    ax = (ax / mag) * 0.1;
    ay = (ay / mag) * 0.1;
    this.vx += ax;
    this.vy += ay;
    // limit speed to 2 (original setLimit)
    const speedSq = this.vx * this.vx + this.vy * this.vy;
    if (speedSq > 4) {
      const s = Math.sqrt(speedSq);
      this.vx = (this.vx / s) * 2;
      this.vy = (this.vy / s) * 2;
    }
    this.x += this.vx;
    this.y += this.vy;
  }

  draw(renderer: Renderer, area: DrawArea): void {
    const x = Math.round(this.x);
    const y = Math.round(this.y);
    if (x >= 0 && y >= 0 && x < area.width && y < area.height) {
      renderer.fgColor(this.color).setPixel(area.x + x, area.y + y);
    }
  }
}

export class ScreensaverModule implements Module {
  readonly name = "screensaver";
  private bubbles: Bubble[] = [];
  private frame = 0;
  private placed = false;

  constructor(bubbleCount = 10) {
    // bubbles are placed on the first draw, when the area size is known
    for (let i = 0; i < bubbleCount; i++) {
      this.bubbles.push(new Bubble(1, 1));
    }
  }

  async start(): Promise<void> {
    // placed lazily in draw(); nothing to fetch
  }

  draw(renderer: Renderer, area: DrawArea): void {
    if (!this.placed) {
      this.placed = true;
      for (const bubble of this.bubbles) {
        bubble.x = Math.random() * area.width;
        bubble.y = Math.random() * area.height;
      }
    }

    // the original reset the dotted grid every 1000 frames
    if (this.frame % RESET_EVERY === 0) {
      for (let x = 0; x < area.width; x += 10) {
        for (let y = 0; y < area.height; y += 10) {
          renderer.fgColor(0xffffff).setPixel(area.x + x, area.y + y);
        }
      }
    }

    for (const bubble of this.bubbles) {
      bubble.update(area.width, area.height, this.frame);
      bubble.draw(renderer, area);
    }
    this.frame++;
  }
}
