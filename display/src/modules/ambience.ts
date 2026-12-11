import { Module, Renderer, DrawArea } from "@uschi/renderer";

/**
 * Ambience (issue #68): two full-screen moods on the matrix - `lava`
 * (a lava lamp) and `campfire` (a campfire). One class, two presets,
 * adapted from the two referenced web animations:
 *
 * - lava: the metaball technique of the classic lava-lamp demos - per
 *   pixel the field sum Σ r²/d² over the blobs, a threshold forms the
 *   waxy surface, close blobs MERGE and split again, the core glows
 *   brighter; blobs wander sinusoidally around their anchor, the
 *   background is the dim glass of the lamp.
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

/** One lava blob: an anchor plus its sinusoidal wander, the influence
 * radius for the metaball field. */
interface LavaBlob {
  ax: number;
  ay: number;
  radius: number;
  wx: number; // horizontal wander amplitude
  wy: number; // vertical wander amplitude
  phase: number;
}

/**
 * The lava lamp's dim glass color: violet, barely lit. Everything
 * below the metaball threshold stays here instead of pure black -
 * the pen's tinted background.
 */
const LAVA_GLASS = 0x0d0022;
/** The wax color ramp by field strength: dark rim, wax, hot core. */
const LAVA_RIM = 0xb32d00;
const LAVA_WAX = 0xff5a00;
const LAVA_CORE = 0xffc400;

/**
 * The ambience modules run darker than the information modules: the
 * dispatcher resets brightness to 20 every frame, the mood light
 * lowers it again - less current per row scan, so the bench supply
 * does not sag and flash random horizontal stripes on bright rows
 * (the VideoService documented the same sag, see its notes). A mood
 * light is allowed to be cozy.
 */
const AMBIENCE_BRIGHTNESS_DEFAULT = 13;

/**
 * Tunable via LED_AMBIENCE_BRIGHTNESS (1-100, default 13): the flicker
 * gate experiments sweep this together with the PWM env overrides in
 * packages/shared/src/config.ts - no rebuild needed for either.
 */
function ambienceBrightness(): number {
  const value = Number(process.env.LED_AMBIENCE_BRIGHTNESS);
  if (Number.isInteger(value) && value >= 1 && value <= 100) {
    return value;
  }
  return AMBIENCE_BRIGHTNESS_DEFAULT;
}

/**
 * Content dimming for the campfire (issue #70): scales the fire
 * palette's colors down while the matrix PWM brightness stays high.
 * The FM6126A stripes come from short PWM pulses at low brightness
 * values, not from the pixel values - a dark palette on full-length
 * pulses should stay calm where the same look via brightness(13)
 * flickered.
 *
 * Tunable via LED_AMBIENCE_CONTENT_SCALE (0-1, default 1 = untouched).
 */
function contentScale(): number {
  const value = Number(process.env.LED_AMBIENCE_CONTENT_SCALE);
  if (value > 0 && value <= 1) {
    return value;
  }
  return 1;
}

/** Scales a 0xRRGGBB color towards black by the given factor. */
function scaleColor(rgb: number, scale: number): number {
  const r = Math.round(((rgb >> 16) & 0xff) * scale);
  const g = Math.round(((rgb >> 8) & 0xff) * scale);
  const b = Math.round((rgb & 0xff) * scale);
  return (r << 16) | (g << 8) | b;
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
  private blobs: LavaBlob[] = [];
  /** The metaball field per pixel, reused across frames. */
  private field: Float32Array | null = null;
  private heat: Uint8Array | null = null;
  private heatWidth = 0;
  private hotSpot: HotSpot = { x: 0, vx: 0 };
  private flares: Flare[] = [];
  private palette: number[] = [];
  /** Flicker-gate experiment switch: freeze the simulation and only
   * re-render the same frame - separates content artifacts from
   * scan artifacts (LED_AMBIENCE_FREEZE=1). */
  private frozen = process.env.LED_AMBIENCE_FREEZE === "1";

  constructor(preset: AmbiencePreset, rand: () => number = Math.random) {
    this.preset = preset;
    this.name = preset;
    this.rand = rand;
    const scale = contentScale();
    this.palette =
      scale === 1 ? firePalette() : firePalette().map((c) => scaleColor(c, scale));
  }

  start(): void {}

  draw(renderer: Renderer, area: DrawArea): void {
    // cozier than the information modules: less current per row scan
    renderer.brightness(ambienceBrightness());
    // buffers are placed on the first draw, when the area is known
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
      // five blobs spread over the lamp, wander amplitudes keep them
      // merging and splitting
      for (let i = 0; i < 5; i++) {
        this.blobs.push({
          ax: (area.width / 5) * (i + 0.5),
          ay: area.height * (0.2 + rand() * 0.6),
          radius: 10 + rand() * 9,
          wx: 6 + rand() * 10,
          wy: 5 + rand() * 9,
          phase: rand() * Math.PI * 2,
        });
      }
      this.field = new Float32Array(area.width * area.height);
      return;
    }
    this.heatWidth = area.width;
    this.heat = new Uint8Array(area.width * area.height);
    this.hotSpot = { x: area.width / 2, vx: 0 };
    this.flares = [];
  }

  /**
   * The metaball lava lamp: the field sum over the wandering blobs,
   * a threshold as the waxy surface, the strength picks the wax color.
   * The dim glass is the cleared background - one native fill instead
   * of 24k pixel calls - and the field is accumulated per blob into
   * bounding boxes, far from every blob the wax is below the
   * threshold anyway. fgColor is only touched on color changes.
   */
  private drawLava(renderer: Renderer, area: DrawArea): void {
    renderer.bgColor(LAVA_GLASS).clear();
    const field = this.field as Float32Array;
    field.fill(0);
    const w = area.width;
    const h = area.height;
    for (const blob of this.blobs) {
      const x = blob.ax + Math.sin(this.frame * 0.009 + blob.phase) * blob.wx;
      const y = blob.ay + Math.sin(this.frame * 0.006 + blob.phase * 1.7) * blob.wy;
      const r2 = blob.radius * blob.radius;
      const reach = blob.radius * 2.6; // beyond ~2.6r the field is negligible
      const minX = Math.max(0, Math.floor(x - reach));
      const maxX = Math.min(w - 1, Math.ceil(x + reach));
      const minY = Math.max(0, Math.floor(y - reach));
      const maxY = Math.min(h - 1, Math.ceil(y + reach));
      for (let py = minY; py <= maxY; py++) {
        const dy = py - y;
        const row = py * w;
        for (let px = minX; px <= maxX; px++) {
          const dx = px - x;
          field[row + px] += r2 / (dx * dx + dy * dy + 1);
        }
      }
    }
    let lastColor = -1;
    for (let py = 0; py < h; py++) {
      const row = py * w;
      for (let px = 0; px < w; px++) {
        const value = field[row + px];
        if (value < 1) {
          continue; // glass: already on the panel via the background
        }
        const color = value < 1.15 ? LAVA_RIM : value < 1.7 ? LAVA_WAX : LAVA_CORE;
        if (color !== lastColor) {
          renderer.fgColor(color);
          lastColor = color;
        }
        renderer.setPixel(area.x + px, area.y + py);
      }
    }
    // back to black: the next module's clear must not inherit the glass
    renderer.bgColor(0x000000);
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

    if (simulate) {
    // the hot spot drifts sideways and occasionally jumps - the fire
    // breathes in different directions
    this.hotSpot.vx += (rand() - 0.5) * 1.4;
    this.hotSpot.vx = Math.max(-2.2, Math.min(2.2, this.hotSpot.vx));
    this.hotSpot.x += this.hotSpot.vx;
    if (this.hotSpot.x < 8 || this.hotSpot.x > w - 8 || rand() < 0.005) {
      this.hotSpot.vx *= -0.6;
      this.hotSpot.x = Math.max(8, Math.min(w - 8, this.hotSpot.x));
    }

    // seed the bottom rows: strong around the hot spot, flaring little
    // tongues lick up from the rest of the bottom edge. The heat stays
    // below the palette's white-ish range: peak LED load sags the
    // bench supply and flickers the panel (VideoService notes)
    for (let x = 0; x < w; x++) {
      const distance = Math.abs(x - this.hotSpot.x);
      const coreHeat = Math.max(0, 210 - distance * 2.6);
      const seed = Math.min(255, coreHeat);
      heat[(h - 1) * w + x] = seed;
      heat[(h - 2) * w + x] = seed > 40 ? Math.max(0, seed - 30) : 0;
    }

    // the flares: short-lived, wide tongues that grow, flicker and
    // die - spawned along the bottom edge but NEVER on the hot spot:
    // their pulsing heat would make the main flame flicker. The main
    // fire stays calm, the edges stay lively.
    if (this.flares.length < 9 && rand() < 0.5) {
      let x = 4 + rand() * (w - 8);
      for (let tries = 0; tries < 6; tries++) {
        const candidate = 4 + rand() * (w - 8);
        x = candidate;
        if (Math.abs(candidate - this.hotSpot.x) > 34) {
          break; // far enough from the hot spot
        }
      }
      this.flares.push({
        x,
        width: 5 + rand() * 9,
        heat: 150 + rand() * 60,
        age: 0,
        maxAge: 15 + rand() * 25,
      });
    }
    this.flares = this.flares.filter((flare) => flare.age < flare.maxAge);
    for (const flare of this.flares) {
      flare.age++;
      // the heat breathes slowly and fades out at the end: a fast,
      // deep pulse would swing the total brightness frame to frame -
      // a 10 Hz flicker on the panel, not a living flame
      const lifetime = flare.age / flare.maxAge;
      const pulse = 0.75 + 0.25 * Math.sin(flare.age * 0.18);
      const current = flare.heat * pulse * (1 - lifetime);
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
    } // simulate

    // map every cell through the palette onto the panel; unlit cells
    // stay black (the dispatcher cleared), fgColor only on changes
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
