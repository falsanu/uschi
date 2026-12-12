/**
 * The lava lamp's wax as a feedback field (issue #68 follow-up), after
 * the idea of isohedral's Genuary 2024 "Lava lamp" p5.js sketch - an
 * own implementation of the technique, no code taken over:
 *
 * - the state is a binary image: wax (1) or glass (0)
 * - every step a static noise texture, slowly turning and circling
 *   around the middle, darkens the state (a multiply with a breathing
 *   strength): where dark noise passes over the wax, it is eaten away
 * - a blur and a low threshold turn the result back into a binary
 *   image: blur plus a threshold below one half lets the wax swell and
 *   rounds every edge - the blobs grow, merge, are cut and pinch off
 *
 * Both forces in balance give the slow lava-lamp morphing. The blurred
 * value of the last step stays available for rendering: it is smooth
 * at the wax edges and shimmers inside the wax, the color ramp reads
 * it instead of the hard binary state.
 *
 * Cost per step on 192x128: one texture lookup per pixel and four
 * sliding-window passes (two box blurs), no allocations.
 */

/** Side length of the square noise texture; a power of two for wrapping. */
const TEXTURE = 256;
/** Lattice cell of the coarsest noise octave in pixels: the blob scale. */
const NOISE_CELL = 32;
/** Noise octaves and their falloff (fractal sum). */
const OCTAVES = 4;
const FALLOFF = 0.5;

/** The threshold after the blur: below one half, the wax swells. */
export const LAVA_THRESHOLD = 0.3;
/** The wax share the balance steers towards. */
const TARGET_SHARE = 0.4;
/** Box blur radius (applied twice - close to a gaussian). */
const BLUR_RADIUS = 2;

export class LavaField {
  readonly width: number;
  readonly height: number;
  /** The binary state: 1 wax, 0 glass. */
  private state: Float32Array;
  /** The blurred value of the last step, 0..1 - read by the renderer. */
  readonly value: Float32Array;
  private scratch: Float32Array;
  private texture: Float32Array;
  private step_ = 0;
  /** Wax share after the last step. */
  private share = 0;
  /** Simulation speed: motion per step, relative to a 60 fps original. */
  private speed: number;

  constructor(width: number, height: number, rand: () => number, speed = 1) {
    this.width = width;
    this.height = height;
    this.speed = speed;
    this.state = new Float32Array(width * height);
    this.value = new Float32Array(width * height);
    this.scratch = new Float32Array(width * height);
    this.texture = noiseTexture(rand);
    // start: the noise itself, cut at one half - a random wax landscape
    const offset = Math.floor(rand() * TEXTURE);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const t = this.texture[((y + offset) & (TEXTURE - 1)) * TEXTURE + ((x + offset) & (TEXTURE - 1))];
        this.state[y * width + x] = t > 0.5 ? 1 : 0;
      }
    }
    this.value.set(this.state);
    this.share = this.state.reduce((sum, v) => sum + v, 0) / this.state.length;
  }

  /** One feedback step: multiply by the moving noise, blur, threshold. */
  step(): void {
    const w = this.width;
    const h = this.height;
    const n = ++this.step_ * this.speed;
    // the texture circles around the middle and turns slowly; the
    // multiply strength breathes - all on incommensurable periods, the
    // pattern never repeats
    const circle = n * 0.0028;
    const angle = n * 0.0022;
    // the wax keeps itself in balance: little wax weakens the eating,
    // a full lamp strengthens it - left alone, the field can die out
    // completely (glass never grows back) or flood the lamp
    const balance = Math.min(1.15, Math.max(0.55, 1 + (this.share - TARGET_SHARE) * 1.2));
    const strength = Math.min(0.97, ((200 + 30 * Math.sin(n * 0.0051)) / 255) * balance);
    const cx = w / 2 + 24 * Math.cos(circle);
    const cy = h / 2 + 24 * Math.sin(circle);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const keep = 1 - strength;
    const half = TEXTURE / 2;
    const mask = TEXTURE - 1;
    const state = this.state;
    const value = this.value;
    const texture = this.texture;
    for (let y = 0; y < h; y++) {
      const dy = y - cy;
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (state[i] === 0) {
          value[i] = 0;
          continue;
        }
        // the inverse rotation: which texel lies under this pixel
        const dx = x - cx;
        const tx = (Math.round(cos * dx + sin * dy + half)) & mask;
        const ty = (Math.round(-sin * dx + cos * dy + half)) & mask;
        value[i] = keep + strength * texture[ty * TEXTURE + tx];
      }
    }
    boxBlur(value, this.scratch, w, h, BLUR_RADIUS);
    boxBlur(value, this.scratch, w, h, BLUR_RADIUS);
    let wax = 0;
    for (let i = 0; i < state.length; i++) {
      const on = value[i] > LAVA_THRESHOLD ? 1 : 0;
      state[i] = on;
      wax += on;
    }
    this.share = wax / state.length;
  }

  /** Share of the area that is wax, 0..1. */
  waxShare(): number {
    return this.share;
  }
}

/**
 * A separable box blur in place (horizontal into scratch, vertical
 * back), sliding windows with clamped edges - O(pixels) regardless of
 * the radius.
 */
export function boxBlur(data: Float32Array, scratch: Float32Array, w: number, h: number, r: number): void {
  const span = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    for (let k = -r; k <= r; k++) {
      sum += data[row + Math.min(w - 1, Math.max(0, k))];
    }
    for (let x = 0; x < w; x++) {
      scratch[row + x] = sum / span;
      sum += data[row + Math.min(w - 1, x + r + 1)] - data[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let k = -r; k <= r; k++) {
      sum += scratch[Math.min(h - 1, Math.max(0, k)) * w + x];
    }
    for (let y = 0; y < h; y++) {
      data[y * w + x] = sum / span;
      sum += scratch[Math.min(h - 1, y + r + 1) * w + x] - scratch[Math.max(0, y - r) * w + x];
    }
  }
}

/**
 * A tileable gradient-noise texture (TEXTURE²), a fractal sum of
 * OCTAVES octaves, normalized to 0..1. The lattice of every octave
 * divides the texture, so it wraps seamlessly - the turning texture
 * never shows a seam.
 */
export function noiseTexture(rand: () => number): Float32Array {
  const out = new Float32Array(TEXTURE * TEXTURE);
  let amplitude = 1;
  let cell = NOISE_CELL;
  for (let octave = 0; octave < OCTAVES; octave++) {
    const lattice = TEXTURE / cell;
    // one random unit gradient per lattice point
    const gx = new Float32Array(lattice * lattice);
    const gy = new Float32Array(lattice * lattice);
    for (let i = 0; i < gx.length; i++) {
      const a = rand() * Math.PI * 2;
      gx[i] = Math.cos(a);
      gy[i] = Math.sin(a);
    }
    const dot = (ix: number, iy: number, fx: number, fy: number): number => {
      const g = (iy % lattice) * lattice + (ix % lattice);
      return gx[g] * fx + gy[g] * fy;
    };
    for (let y = 0; y < TEXTURE; y++) {
      const iy = Math.floor(y / cell);
      const fy = y / cell - iy;
      const sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
      for (let x = 0; x < TEXTURE; x++) {
        const ix = Math.floor(x / cell);
        const fx = x / cell - ix;
        const sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
        const n00 = dot(ix, iy, fx, fy);
        const n10 = dot(ix + 1, iy, fx - 1, fy);
        const n01 = dot(ix, iy + 1, fx, fy - 1);
        const n11 = dot(ix + 1, iy + 1, fx - 1, fy - 1);
        const top = n00 + (n10 - n00) * sx;
        const bottom = n01 + (n11 - n01) * sx;
        out[y * TEXTURE + x] += amplitude * (top + (bottom - top) * sy);
      }
    }
    amplitude *= FALLOFF;
    cell = Math.max(1, cell / 2);
  }
  let min = Infinity;
  let max = -Infinity;
  for (const v of out) {
    min = Math.min(min, v);
    max = Math.max(max, v);
  }
  // normalize, then pull towards the middle like a classic Perlin sum:
  // mostly mid-gray, the darkest spots rare
  for (let i = 0; i < out.length; i++) {
    out[i] = (out[i] - min) / (max - min);
  }
  return out;
}
