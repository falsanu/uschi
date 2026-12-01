import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";

/**
 * The watch faces: a full-content-area clock module (issue #28) - the
 * pendant to Tidbyt/Divoom clock faces. Three faces in v1: digital
 * (10x20 pixel font), analog (hands via drawLine/drawCircle) and a
 * binary clock. The time comes from the Pi's local clock, like the
 * header clock; the frame rate stays at the 1 s default - every face
 * changes at most once per second (no FRAME_MS entry, see index.ts).
 */

export const WATCHFACES = ["digital", "analog", "binary"] as const;
export type Watchface = (typeof WATCHFACES)[number];
export const DEFAULT_WATCHFACE: Watchface = "digital";

/**
 * Parses a face name from env or the config file: anything unknown,
 * empty or missing falls back to the default (guarded like pixelGifQuery).
 */
export function normalizeWatchface(value: string | undefined | null): Watchface {
  const face = (value ?? "").trim().toLowerCase();
  return (WATCHFACES as readonly string[]).includes(face) ? (face as Watchface) : DEFAULT_WATCHFACE;
}

/**
 * The face to show: a fixed name (env) or a source that is re-evaluated
 * every frame (the config file), so a face switch takes effect on the
 * next frame - no respawn, no dark panel.
 */
export type FaceSource = string | (() => string);

/**
 * Injectable time source so the faces are deterministically testable;
 * the default reads the Pi's local clock like the header clock does.
 */
export interface TimeSource {
  now(): Date;
}

export class SystemTimeSource implements TimeSource {
  now(): Date {
    return new Date();
  }
}

/** The dial/face colors: hands and digits white, the dial in the uschi blue. */
const DIAL_COLOR = 0x075078;
const HAND_COLOR = 0xffffff;
const SECOND_COLOR = 0xff0000;
/** Unlit binary cells: dim gray placeholders so the grid stays readable. */
const CELL_OFF_COLOR = 0x202020;
const BINARY_GROUP_COLORS = [0xff0000, 0x00ff00, 0x0000ff]; // hours, minutes, seconds

/** Hand endpoint for a full-circle fraction (0 = up, clockwise). */
function hand(cx: number, cy: number, fraction: number, length: number): [number, number] {
  const angle = fraction * 2 * Math.PI;
  return [
    cx + Math.round(Math.sin(angle) * length),
    cy - Math.round(Math.cos(angle) * length),
  ];
}

export class WatchfacesModule implements Module {
  readonly name = "watchfaces";
  private faceSource: FaceSource;
  private font: FontInstance;
  private time: TimeSource;

  constructor(face: FaceSource, font: FontInstance, options: { time?: TimeSource } = {}) {
    this.faceSource = face;
    this.font = font;
    this.time = options.time ?? new SystemTimeSource();
  }

  /** The current face: a provider source is re-read per frame (config
   * file), a fixed string is normalized once. Unknown -> digital. */
  get face(): Watchface {
    const value = typeof this.faceSource === "function" ? this.faceSource() : this.faceSource;
    return normalizeWatchface(value);
  }

  start(): void {
    // nothing to start: the face is read per frame, the clock on every draw
  }

  draw(renderer: Renderer, area: DrawArea): void {
    const now = this.time.now();
    if (this.face === "analog") {
      this.drawAnalog(renderer, area, now);
    } else if (this.face === "binary") {
      this.drawBinary(renderer, area, now);
    } else {
      this.drawDigital(renderer, area, now);
    }
  }

  /** HH:MM in the 10x20 pixel font, centered in the content area. */
  private drawDigital(renderer: Renderer, area: DrawArea, now: Date): void {
    const text = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const x = area.x + Math.max(0, Math.floor((area.width - this.font.stringWidth(text)) / 2));
    const y = area.y + Math.max(0, Math.floor((area.height - this.font.height()) / 2));
    renderer.fgColor(HAND_COLOR).font(this.font).drawText(text, x, y);
  }

  /** Analog dial: circle, 12 hour ticks, hour/minute/second hands. */
  private drawAnalog(renderer: Renderer, area: DrawArea, now: Date): void {
    const cx = area.x + Math.floor(area.width / 2);
    const cy = area.y + Math.floor(area.height / 2);
    const radius = Math.max(2, Math.floor(Math.min(area.width, area.height) / 2) - 1);

    renderer.fgColor(DIAL_COLOR);
    renderer.drawCircle(cx, cy, radius);
    renderer.fgColor(HAND_COLOR);
    for (let hour = 0; hour < 12; hour++) {
      const [tickX0, tickY0] = hand(cx, cy, hour / 12, radius - 2);
      const [tickX1, tickY1] = hand(cx, cy, hour / 12, radius);
      renderer.drawLine(tickX0, tickY0, tickX1, tickY1);
    }

    const minute = now.getMinutes() + now.getSeconds() / 60;
    const hour = (now.getHours() % 12) + minute / 60;
    const [hourX, hourY] = hand(cx, cy, hour / 12, Math.round(radius * 0.5));
    const [minuteX, minuteY] = hand(cx, cy, minute / 60, Math.round(radius * 0.8));
    renderer.fgColor(HAND_COLOR);
    renderer.drawLine(cx, cy, hourX, hourY);
    renderer.drawLine(cx, cy, minuteX, minuteY);

    // the second hand: red, one step per 1 s frame
    const [secondX, secondY] = hand(cx, cy, now.getSeconds() / 60, Math.round(radius * 0.9));
    renderer.fgColor(SECOND_COLOR);
    renderer.drawLine(cx, cy, secondX, secondY);
    renderer.fgColor(HAND_COLOR);
    renderer.setPixel(cx, cy);
  }

  /**
   * Binary clock: 6 columns (hour/minute/second, tens and ones each),
   * 4 bit rows (8/4/2/1, most significant on top). Each cell is an
   * outlined square: lit in its group color, unlit dim gray. 6 px cells
   * with a 1 px row gap are the panel's pick: hollow squares that never
   * touch (7 px would need zero gap and the boxes would sit on each
   * other - rejected on the panel).
   */
  private drawBinary(renderer: Renderer, area: DrawArea, now: Date): void {
    const values = [
      Math.floor(now.getHours() / 10),
      now.getHours() % 10,
      Math.floor(now.getMinutes() / 10),
      now.getMinutes() % 10,
      Math.floor(now.getSeconds() / 10),
      now.getSeconds() % 10,
    ];
    const bits = 4;
    const rowsGap = 1;
    const columnsGap = 3;
    const columns = values.length;
    // as big as fits with a visible gap, capped at 6 px, at least 1 px
    const cell = Math.max(
      1,
      Math.min(
        6,
        Math.floor((area.height - (bits - 1) * rowsGap) / bits),
        Math.floor((area.width - (columns - 1) * columnsGap) / columns)
      )
    );
    const totalWidth = columns * cell + (columns - 1) * columnsGap;
    const totalHeight = bits * cell + (bits - 1) * rowsGap;
    const x0 = area.x + Math.floor((area.width - totalWidth) / 2);
    const y0 = area.y + Math.floor((area.height - totalHeight) / 2);

    for (let column = 0; column < values.length; column++) {
      const color = BINARY_GROUP_COLORS[Math.floor(column / 2)];
      for (let row = 0; row < bits; row++) {
        const bit = 1 << (bits - 1 - row);
        const left = x0 + column * (cell + columnsGap);
        const top = y0 + row * (cell + rowsGap);
        renderer.fgColor(values[column] & bit ? color : CELL_OFF_COLOR);
        renderer.drawRect(left, top, cell, cell);
      }
    }
  }
}
