import { Module, Renderer, DrawArea } from "@uschi/renderer";
import { LavaField, LAVA_THRESHOLD, boxBlur } from "./lavaField.js";

/**
 * Ambience (issue #68): two full-screen moods on the matrix - `lava`
 * (a lava lamp) and `campfire` (a campfire). One class, two presets,
 * adapted from the two referenced web animations:
 *
 * - lava: a feedback field after isohedral's Genuary 2024 "Lava lamp"
 *   sketch (own implementation, see lavaField.ts) - a turning noise
 *   texture eats into the wax, blur and threshold let it swell and
 *   round off; blobs grow, merge, pinch off. A red-orange ramp over the
 *   blurred value colors the wax, a dark glow rims it in the glass.
 * - campfire: the classic heat-buffer fire ("Fire on Tap" style) - the
 *   bottom rows are seeded with wandering hot spots, the heat
 *   propagates upwards with cooling and turbulence, a fire palette
 *   maps every heat value to its color. Tongues and embers emerge
 *   from the algorithm, nothing is drawn as shapes.
 *
 * A fullPanel module: the dispatcher grants the whole 192x128 and
 * draws no chrome (#68). Never in a rotation, never a footer.
 * Randomness is injectable for tests (the screensaver bubble
 * pattern); buffers are placed lazily on the first draw, when the
 * area size is known.
 */

export type AmbiencePreset = "lava" | "campfire";

/** The fire palette as 256 steps: black over deep red, red, orange,
 * yellow to a warm tip. The tip stays below white: the bench power
 * supply sags on bright full-area frames (see the VideoService
 * notes) - the hottest cells are an orange-yellow, never near-white. */
export function firePalette(): number[] {
  const palette: number[] = [];
  const stops = [
    { at: 0, rgb: [0, 0, 0] },
    { at: 60, rgb: [90, 8, 0] },
    { at: 120, rgb: [215, 55, 0] },
    { at: 180, rgb: [250, 130, 15] },
    { at: 255, rgb: [255, 205, 90] },
  ];
  for (let i = 0; i < stops.length - 1; i++) {
    const from = stops[i];
    const to = stops[i + 1];
    const steps = to.at - from.at;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      palette.push(
        (Math.round(from.rgb[0] + (to.rgb[0] - from.rgb[0]) * t) << 16) |
        (Math.round(from.rgb[1] + (to.rgb[1] - from.rgb[1]) * t) << 8) |
        Math.round(from.rgb[2] + (to.rgb[2] - from.rgb[2]) * t)
      );
    }
  }
  while (palette.length < 256) {
    palette.push(0xffcd5a);
  }
  return palette;
}

/**
 * The lava colors over the field's blurred value 0..1: dark glass, a
 * faint red glow just outside the wax, then the wax from a deep red rim
 * over orange to an amber core. The core stays below yellow-white -
 * bright full-area frames sag the bench supply (VideoService notes).
 */
const LAVA_STOPS: { at: number; rgb: [number, number, number] }[] = [
  { at: 0, rgb: [20, 2, 0] },
  { at: 0.08, rgb: [20, 2, 0] },
  { at: 0.2, rgb: [60, 6, 0] },
  { at: LAVA_THRESHOLD, rgb: [140, 18, 0] },
  { at: 0.45, rgb: [235, 55, 0] },
  { at: 0.62, rgb: [255, 95, 0] },
  { at: 0.8, rgb: [255, 140, 20] },
  { at: 1, rgb: [255, 160, 40] },
];
/** Color steps of the lava ramp: few enough for few fgColor calls. */
const LAVA_STEPS = 48;
/** Field steps per drawn frame and the motion per step (1 = the 60 fps
 * sketch): at 25 fps the lamp morphs slowly, like real wax. */
const LAVA_STEPS_PER_FRAME = 1;
const LAVA_SPEED = 1.2;
/** The ambience target frame period: 25 fps for both moods. */
export const AMBIENCE_FRAME_MS = 40;
/** Extra blur radius for the lava's look only (not fed back into the
 * field): soft, glowing wax edges. */
const LAVA_SOFTEN = 2;

/** The lava ramp as LAVA_STEPS colors, index = round(value * (steps-1)). */
export function lavaPalette(): number[] {
  const palette: number[] = [];
  for (let i = 0; i < LAVA_STEPS; i++) {
    const v = i / (LAVA_STEPS - 1);
    let k = 0;
    while (k < LAVA_STOPS.length - 2 && v > LAVA_STOPS[k + 1].at) {
      k++;
    }
    const from = LAVA_STOPS[k];
    const to = LAVA_STOPS[k + 1];
    const t = Math.min(1, Math.max(0, (v - from.at) / (to.at - from.at)));
    const c = (j: number) => Math.round(from.rgb[j] + (to.rgb[j] - from.rgb[j]) * t);
    palette.push((c(0) << 16) | (c(1) << 8) | c(2));
  }
  return palette;
}

/**
 * Mood-light brightness per preset. The dispatcher resets brightness to
 * 20 every frame; the ambience modules set their own. The low values
 * used to stripe - not from the supply or the FM6126A, but from
 * software OE pulsing (issue #70): with hardware pulsing
 * (LED_HARDWARE_PULSE, packages/shared/src/config.ts) even 13 is calm.
 * The campfire runs at 50 - "muggelig warm"; the lava lamp stays cozy.
 */
const AMBIENCE_BRIGHTNESS_DEFAULT: Record<AmbiencePreset, number> = {
  campfire: 50,
  lava: 13,
};

/**
 * Tunable via LED_AMBIENCE_BRIGHTNESS (1-100): overrides both presets'
 * defaults - no rebuild needed.
 */
function ambienceBrightness(preset: AmbiencePreset): number {
  const value = Number(process.env.LED_AMBIENCE_BRIGHTNESS);
  if (Number.isInteger(value) && value >= 1 && value <= 100) {
    return value;
  }
  return AMBIENCE_BRIGHTNESS_DEFAULT[preset];
}

/**
 * The campfire's pace in simulation steps per frame at 25 fps.
 * 1.0 is the calm pace approved first on 2026-12-12 - the fallback;
 * 1.5 is the livelier pace on trial. LED_CAMPFIRE_SPEED (0.25-4)
 * overrides it without a rebuild.
 */
const CAMPFIRE_SPEED = 1.5;

function campfireSpeed(): number {
  const value = Number(process.env.LED_CAMPFIRE_SPEED);
  if (Number.isFinite(value) && value >= 0.25 && value <= 4) {
    return value;
  }
  return CAMPFIRE_SPEED;
}

/** The campfire's wandering hot spot in the seed row. */
interface HotSpot {
  x: number;
  vx: number;
}

/** One little tongue licking up from the bottom edge: a short-lived
 * flare with width, a heat profile and a lifetime - bigger than the
 * single-pixel embers, smaller than the main fire. */
interface Flare {
  x: number;
  width: number;
  heat: number;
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
  private lava: LavaField | null = null;
  /** Campfire simulation steps owed (fractional speeds) and taken. */
  private campfireSteps = 0;
  private campfireTick = 0;
  private lavaColors = lavaPalette();
  /** The softened copy of the lava field the colors are read from. */
  private lavaLook: Float32Array | null = null;
  private lavaScratch: Float32Array | null = null;
  /** Pacing: the clock waits frameMs AFTER draw and sync, so the
   * wait is steered by the measured period towards AMBIENCE_FRAME_MS. */
  private wait = AMBIENCE_FRAME_MS;
  private lastDrawAt = 0;
  private periodSum = 0;
  private periodCount = 0;
  private heat: Uint8Array | null = null;
  private heatWidth = 0;
  private hotSpot: HotSpot = { x: 0, vx: 0 };
  private flares: Flare[] = [];
  private palette = firePalette();
  /** Flicker-gate experiment switch: freeze the simulation and only
   * re-render the same frame - separates content artifacts from
   * scan artifacts (LED_AMBIENCE_FREEZE=1). */
  private frozen = process.env.LED_AMBIENCE_FREEZE === "1";

  constructor(preset: AmbiencePreset, rand: () => number = Math.random) {
    this.preset = preset;
    this.name = preset;
    this.rand = rand;
  }

  start(): void {
    this.lastDrawAt = 0;
  }

  /** Both moods steer their wait to hit 25 fps. */
  preferredFrameMs(): number {
    return Math.round(this.wait);
  }

  draw(renderer: Renderer, area: DrawArea): void {
    renderer.brightness(ambienceBrightness(this.preset));
    // buffers are placed on the first draw, when the area is known
    if (!this.placed) {
      this.placed = true;
      this.place(area);
    }
    this.frame++;
    this.pace();
    if (this.preset === "lava") {
      this.drawLava(renderer, area);
    } else {
      this.drawCampfire(renderer, area);
    }
  }

  /** Measures the real frame period and nudges the wait towards the
   * target - draw and sync time come on top of the wait. */
  private pace(): void {
    const now = Date.now();
    if (this.lastDrawAt > 0) {
      const period = now - this.lastDrawAt;
      if (period < AMBIENCE_FRAME_MS * 4) {
        // half the error per frame: settles quickly, no oscillation
        this.wait += (AMBIENCE_FRAME_MS - period) * 0.5;
        this.wait = Math.max(1, Math.min(AMBIENCE_FRAME_MS, this.wait));
        this.periodSum += period;
        this.periodCount++;
        if (this.periodCount === 1500) {
          console.log(`[${this.name}] ${(1000 / (this.periodSum / 1500)).toFixed(1)} fps, wait ${Math.round(this.wait)} ms`);
          this.periodSum = 0;
          this.periodCount = 0;
        }
      }
    }
    this.lastDrawAt = now;
  }

  private place(area: DrawArea): void {
    const rand = this.rand;
    if (this.preset === "lava") {
      this.lava = new LavaField(area.width, area.height, rand, LAVA_SPEED);
      this.lavaLook = new Float32Array(area.width * area.height);
      this.lavaScratch = new Float32Array(area.width * area.height);
      return;
    }
    this.heatWidth = area.width;
    this.heat = new Uint8Array(area.width * area.height);
    this.hotSpot = { x: area.width / 2, vx: 0 };
    this.flares = [];
  }

  /**
   * The feedback lava lamp: step the field, then map every pixel's
   * blurred value through the lava ramp. Every pixel is set (the glass
   * too), fgColor is only touched on color changes.
   */
  private drawLava(renderer: Renderer, area: DrawArea): void {
    const lava = this.lava as LavaField;
    if (!this.frozen || this.frame <= 30) {
      for (let i = 0; i < LAVA_STEPS_PER_FRAME; i++) {
        lava.step();
      }
    }
    // soften a copy for the look: the field itself keeps its own blur
    const value = this.lavaLook as Float32Array;
    value.set(lava.value);
    boxBlur(value, this.lavaScratch as Float32Array, area.width, area.height, LAVA_SOFTEN);
    const colors = this.lavaColors;
    const top = colors.length - 1;
    const w = area.width;
    let lastColor = -1;
    for (let py = 0; py < area.height; py++) {
      const row = py * w;
      for (let px = 0; px < w; px++) {
        const v = value[row + px];
        const color = colors[Math.round((v > 1 ? 1 : v) * top)];
        if (color !== lastColor) {
          renderer.fgColor(color);
          lastColor = color;
        }
        renderer.setPixel(area.x + px, area.y + py);
      }
    }
  }

  /**
   * The heat-buffer campfire: wandering hot spots seed the bottom
   * rows, the heat propagates upwards with cooling and turbulence,
   * the palette maps every cell - tongues and embers are emergent.
   */
  private drawCampfire(renderer: Renderer, area: DrawArea): void {
    const heat = this.heat as Uint8Array;
    const w = this.heatWidth;
    const h = area.height;
    const rand = this.rand;
    // frozen: let the fire build up for 30 frames, then stop the
    // simulation and keep re-rendering the same heat buffer
    const simulate = !this.frozen || this.frame <= 30;

    // the fire's pace: CAMPFIRE_SPEED simulation steps per frame on
    // average - a fractional speed alternates one and two steps
    if (simulate) {
      this.campfireSteps += campfireSpeed();
      while (this.campfireSteps >= 1) {
        this.campfireSteps -= 1;
        this.campfireTick++;
        this.stepCampfire(heat, w, h, rand);
      }
    }

    // map every cell through the palette onto the panel; unlit cells
    // stay black (the dispatcher cleared), fgColor only on changes
    this.paintCampfire(renderer, area, heat, w, h);
  }

  /** One simulation step of the fire: hot spot, seed rows, flares,
   * upward propagation. */
  private stepCampfire(heat: Uint8Array, w: number, h: number, rand: () => number): void {
    // the hot spot sways gently around the middle: a soft spring pulls
    // it back, a little noise keeps it alive - the main flame stays
    // centered, it never wanders off to the sides
    const center = w / 2;
    this.hotSpot.vx += (center - this.hotSpot.x) * 0.003 + (rand() - 0.5) * 0.4;
    this.hotSpot.vx *= 0.95;
    this.hotSpot.x += this.hotSpot.vx;
    this.hotSpot.x = Math.max(center - 24, Math.min(center + 24, this.hotSpot.x));
    // the main flame's height breathes slowly - two incommensurable
    // waves of several seconds, never a fast brightness swing
    const t = this.campfireTick;
    const breath = 0.86 + 0.07 * Math.sin(t * 0.031) + 0.07 * Math.sin(t * 0.0137 + 1.3);

    // seed the bottom rows: strong around the hot spot, flaring little
    // tongues lick up from the rest of the bottom edge. The heat stays
    // below the palette's white-ish range: peak LED load sags the
    // bench supply and flickers the panel (VideoService notes)
    for (let x = 0; x < w; x++) {
      const distance = Math.abs(x - this.hotSpot.x);
      const coreHeat = Math.max(0, 215 * breath - distance * 2.6);
      const seed = Math.min(255, coreHeat);
      heat[(h - 1) * w + x] = seed;
      heat[(h - 2) * w + x] = seed > 40 ? Math.max(0, seed - 30) : 0;
    }

    // the flares: tongues that grow, flicker and die - spawned along
    // the bottom edge but NEVER on the hot spot: their pulsing heat
    // would make the main flame flicker. Their size is spread evenly
    // from a small lick to nearly the main flame: wide, hot flares
    // live longer and rise higher, the fire is a mix of all sizes.
    if (this.flares.length < 11 && rand() < 0.35) {
      let x = 4 + rand() * (w - 8);
      for (let tries = 0; tries < 6; tries++) {
        const candidate = 4 + rand() * (w - 8);
        x = candidate;
        if (Math.abs(candidate - this.hotSpot.x) > 34) {
          break; // far enough from the hot spot
        }
      }
      const size = rand();
      this.flares.push({
        x,
        width: 5 + size * 30,
        heat: 150 + size * 55,
        age: 0,
        maxAge: 20 + size * 110 + rand() * 20,
      });
    }
    this.flares = this.flares.filter((flare) => flare.age < flare.maxAge);
    for (const flare of this.flares) {
      flare.age++;
      // the heat breathes slowly and fades out at the end: a fast,
      // deep pulse would swing the total brightness frame to frame -
      // a 10 Hz flicker on the panel, not a living flame
      const lifetime = flare.age / flare.maxAge;
      const pulse = 0.88 + 0.12 * Math.sin(flare.age * 0.18);
      // swell in, burn, fade out: a soft envelope, mostly at full heat,
      // so a big flare reaches its height and never pops in or out
      const envelope = Math.sqrt(Math.sin(Math.PI * lifetime));
      const current = flare.heat * pulse * envelope;
      const half = flare.width / 2;
      for (let dx = -Math.ceil(half); dx <= Math.ceil(half); dx++) {
        const x = Math.round(flare.x) + dx;
        if (x < 0 || x >= w) {
          continue;
        }
        // the profile: hottest in the middle, fading to the edges
        const edge = 1 - Math.min(1, Math.abs(dx) / (half + 1));
        const value = current * (0.35 + 0.65 * edge);
        const idx = (h - 1) * w + x;
        if (value > heat[idx]) {
          heat[idx] = Math.min(255, value);
          heat[(h - 2) * w + x] = Math.min(255, Math.max(0, value - 25));
        }
      }
    }

    // propagate upwards: the average of the row below with random
    // cooling - the classic fire algorithm. Gentle cooling (an average
    // of ~2 per cell) lets the tongues rise over most of the panel;
    // the noise band is narrow (0-3) - a wide band makes the total
    // brightness swing frame to frame, a 10 Hz flicker on the panel.
    for (let y = 0; y < h - 2; y++) {
      for (let x = 0; x < w; x++) {
        const left = heat[(y + 1) * w + (x > 0 ? x - 1 : 0)];
        const mid = heat[(y + 1) * w + x];
        const right = heat[(y + 1) * w + (x < w - 1 ? x + 1 : w - 1)];
        const two = heat[(y + 2) * w + x];
        const value = (left + mid + right + two) / 4 - Math.floor(rand() * 4);
        heat[y * w + x] = value > 0 ? Math.min(255, value) : 0;
      }
    }
  }

  private paintCampfire(renderer: Renderer, area: DrawArea, heat: Uint8Array, w: number, h: number): void {
    let lastColor = -1;
    for (let py = 0; py < h; py++) {
      const row = py * w;
      for (let px = 0; px < w; px++) {
        const value = heat[row + px];
        if (value === 0) {
          continue;
        }
        const color = this.palette[value];
        if (color !== lastColor) {
          renderer.fgColor(color);
          lastColor = color;
        }
        renderer.setPixel(area.x + px, area.y + py);
      }
    }
  }
}
