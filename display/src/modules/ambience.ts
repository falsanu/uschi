import { Module, Renderer, DrawArea } from "@uschi/renderer";

/**
 * Ambience (issue #68): two full-screen moods on the matrix - `lava`
 * (a lava lamp: slow rising blobs) and `campfire` (flickering flames
 * with sparks). One class, two presets, fully procedural (no assets),
 * curated fixed palettes. A fullPanel module: the dispatcher grants
 * the whole 192x128 and draws no chrome (#68). Never in a rotation,
 * never a footer - deliberately chosen mood light like draw/video.
 * Randomness is injectable for tests (the screensaver bubble
 * pattern); particles are placed lazily on the first draw, when the
 * area size is known.
 */

export type AmbiencePreset = "lava" | "campfire";

/** The lava lamp's classic blob palette. */
const LAVA_COLORS = [0xff6a00, 0xff00aa, 0x9900ff, 0x00cc66];
/** The fire's heat scale, base red over orange to a yellow tip. */
const FLAME_COLORS = [0xd0340c, 0xff6a00, 0xffd500];
/** The campfire's logs and its sparks. */
const LOG_COLOR = 0x5a3a1a;
const LOG_END_COLOR = 0x8a5a2a;
const SPARK_COLOR = 0xffd500;

/** One rising lava blob: position, pulsating radius, drift. */
interface Blob {
  x: number;
  y: number;
  radius: number;
  vx: number;
  vy: number;
  phase: number;
  color: number;
}

/** One flame tongue: position and its flickering height. */
interface Flame {
  x: number;
  height: number;
  baseHeight: number;
}

/** One rising spark that burns out above the flames. */
interface Spark {
  x: number;
  y: number;
  vy: number;
  age: number;
  maxAge: number;
}

export class AmbienceModule implements Module {
  readonly name: string;
  /** The dispatcher grants the full 192x128 and draws no chrome. */
  readonly fullPanel = true;
  private preset: AmbiencePreset;
  private rand: () => number;
  private frame = 0;
  private placed = false;
  private blobs: Blob[] = [];
  private flames: Flame[] = [];
  private sparks: Spark[] = [];

  constructor(preset: AmbiencePreset, rand: () => number = Math.random) {
    this.preset = preset;
    this.name = preset;
    this.rand = rand;
  }

  start(): void {}

  draw(renderer: Renderer, area: DrawArea): void {
    // particles are placed on the first draw, when the area is known
    if (!this.placed) {
      this.placed = true;
      this.place(area);
    }
    this.frame++;
    if (this.preset === "lava") {
      this.drawLava(renderer, area);
    } else {
      this.drawCampfire(renderer, area);
    }
  }

  private place(area: DrawArea): void {
    const rand = this.rand;
    if (this.preset === "lava") {
      for (let i = 0; i < 4; i++) {
        this.blobs.push({
          x: rand() * area.width,
          y: area.height / 2 + rand() * area.height / 2,
          radius: 8 + rand() * 6,
          vx: (rand() - 0.5) * 0.3,
          vy: -(0.15 + rand() * 0.2), // upward: negative y drift
          phase: rand() * Math.PI * 2,
          color: LAVA_COLORS[i % LAVA_COLORS.length],
        });
      }
      return;
    }
    // the campfire: tongues spread across the width, highest in the
    // middle; sparks start above them
    const count = 7;
    for (let i = 0; i < count; i++) {
      const x = area.width * ((i + 0.5) / count);
      const center = Math.abs(x - area.width / 2) / (area.width / 2); // 0 middle, 1 edge
      const baseHeight = (area.height * 0.45) * (1 - 0.6 * center) * (0.85 + rand() * 0.3);
      this.flames.push({ x, height: baseHeight, baseHeight });
    }
    for (let i = 0; i < 4; i++) {
      this.sparks.push(this.newSpark(area, this.flames[i % this.flames.length]));
    }
  }

  /** The lava lamp: blobs rise, drift, pulsate and re-enter below. */
  private drawLava(renderer: Renderer, area: DrawArea): void {
    for (const blob of this.blobs) {
      blob.x += blob.vx;
      if (blob.x < -blob.radius) {
        blob.x = area.width + blob.radius;
      } else if (blob.x > area.width + blob.radius) {
        blob.x = -blob.radius;
      }
      blob.y += blob.vy;
      if (blob.y < -blob.radius) {
        blob.y = area.height + blob.radius; // sunk through the top: re-enter below
        blob.x = this.rand() * area.width;
      }
      const radius = Math.max(3, blob.radius + Math.sin(this.frame * 0.04 + blob.phase) * 1.6);
      this.filledCircle(renderer, area, Math.round(blob.x), Math.round(blob.y), Math.round(radius), blob.color);
    }
  }

  /** The campfire: logs, flickering tongues with a heat scale, sparks. */
  private drawCampfire(renderer: Renderer, area: DrawArea): void {
    const rand = this.rand;
    // the log row at the very bottom
    const logY = area.height - 5;
    for (let x = 4; x < area.width - 4; x += 14) {
      const width = 8 + Math.floor(rand() * 5);
      renderer.fgColor(rand() < 0.5 ? LOG_COLOR : LOG_END_COLOR);
      for (let dx = 0; dx < width && x + dx < area.width - 4; dx++) {
        for (let dy = 0; dy < 4; dy++) {
          renderer.setPixel(area.x + x + dx, area.y + logY + dy);
        }
      }
    }
    // the tongues: heights flicker around their base, the color climbs
    // the heat scale towards the tip
    const base = area.y + area.height - 7;
    for (const flame of this.flames) {
      flame.height += (rand() - 0.5) * 8;
      const maxHeight = flame.baseHeight * 1.25;
      const minHeight = flame.baseHeight * 0.5;
      flame.height = Math.max(minHeight, Math.min(maxHeight, flame.height));
      const halfBase = 2 + Math.round(flame.baseHeight / 18);
      for (let yy = 0; yy < flame.height; yy++) {
        const rel = yy / flame.height; // 0 at the base, 1 at the tip
        const half = Math.max(0, Math.round(halfBase * Math.pow(1 - rel, 1.3)));
        renderer.fgColor(rel < 0.45 ? FLAME_COLORS[0] : rel < 0.8 ? FLAME_COLORS[1] : FLAME_COLORS[2]);
        const py = base - yy;
        if (py < 0) {
          break;
        }
        for (let px = -half; px <= half; px++) {
          const x = area.x + Math.round(flame.x) + px;
          if (x >= 0 && x < area.width + area.x) {
            renderer.setPixel(x, py);
          }
        }
      }
    }
    // sparks rise from the flames and burn out
    for (const spark of this.sparks) {
      spark.age++;
      spark.y -= spark.vy;
      spark.x += (rand() - 0.5) * 1.2;
      if (spark.age > spark.maxAge || spark.y < 1) {
        const replacement = this.newSpark(area, this.flames[Math.floor(rand() * this.flames.length)]);
        spark.x = replacement.x;
        spark.y = replacement.y;
        spark.vy = replacement.vy;
        spark.age = 0;
        spark.maxAge = replacement.maxAge;
      }
      const y = Math.round(spark.y);
      if (y >= 0 && y < area.height) {
        renderer.fgColor(spark.age > spark.maxAge * 0.7 ? FLAME_COLORS[1] : SPARK_COLOR);
        const x = area.x + Math.round(spark.x);
        if (x >= 0 && x < area.width + area.x) {
          renderer.setPixel(x, area.y + y);
        }
      }
    }
  }

  private newSpark(area: DrawArea, flame: Flame): Spark {
    const rand = this.rand;
    return {
      x: flame.x + (rand() - 0.5) * 6,
      y: area.height - 8 - rand() * flame.height,
      vy: 0.6 + rand() * 0.8,
      age: 0,
      maxAge: 25 + Math.floor(rand() * 30),
    };
  }

  /** A filled circle, clipped to the area. */
  private filledCircle(
    renderer: Renderer,
    area: DrawArea,
    cx: number,
    cy: number,
    radius: number,
    color: number
  ): void {
    renderer.fgColor(color);
    for (let dx = -radius; dx <= radius; dx++) {
      const column = Math.floor(Math.sqrt(Math.max(0, radius * radius - dx * dx)));
      for (let dy = -column; dy <= column; dy++) {
        const x = area.x + cx + dx;
        const y = area.y + cy + dy;
        if (x >= 0 && x < area.width + area.x && y >= 0 && y < area.height + area.y) {
          renderer.setPixel(x, y);
        }
      }
    }
  }
}
