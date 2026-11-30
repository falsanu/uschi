import * as fs from "fs";
import * as path from "path";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";

/**
 * Schimpfolino: the swear-word generator, ported from the original
 * Schimpfolino child. Grammar and dictionary format are unchanged; the
 * display child's header already shows the clock, so this module draws
 * only the swear lines. Each swear is held for SWEAR_MS, then fades out
 * and the next one fades in (the fade runs on 20 ms frames like the
 * newsticker, the hold on the 1 Hz clock). Every cycle and every line
 * gets its own random vivid color.
 */

const SWEAR_MS = 5000; // wall-clock hold, frame-rate independent
const FADE_FRAME_MS = 20;
const FADE_FRAMES = 25; // ~500 ms fade at FADE_FRAME_MS

export type Swear = { first: string; second: string };

/** # -> ae, $ -> oe, % -> ue, & -> AE, ' -> OE, * -> ss (dictionary encoding). */
function replaceSpecialCharacters(input: string): string {
  return input
    .replace(/#/g, "ae")
    .replace(/\$/g, "oe")
    .replace(/%/g, "ue")
    .replace(/&/g, "AE")
    .replace(/'/g, "OE")
    .replace(/\*/g, "ss");
}

/** Loads the eeprom1..eeprom5 word lists from a dictionary folder. */
export function loadDictionary(directoryPath: string): Record<string, string[]> {
  if (!fs.existsSync(directoryPath)) {
    throw new Error(`The directory "${directoryPath}" does not exist.`);
  }
  const words: Record<string, string[]> = {};
  for (const file of fs.readdirSync(directoryPath)) {
    const filePath = path.join(directoryPath, file);
    if (fs.statSync(filePath).isFile() && file.endsWith(".txt")) {
      const content = fs.readFileSync(filePath, "utf-8");
      words[path.parse(file).name] = content
        .split(/\s+/)
        .filter((word) => word.length > 1)
        .map(replaceSpecialCharacters);
    }
  }
  return words;
}

/** A random vivid color: full saturation and brightness, random hue. */
function randomVividColor(): number {
  // HSV with s = 1, v = 1: one channel lands on 255, one on 0 - never gray
  const hue = Math.random() * 6; // six 60-degree sectors
  const sector = Math.floor(hue) % 6;
  const f = hue - Math.floor(hue);
  const table: Array<[number, number, number]> = [
    [1, f, 0],
    [1 - f, 1, 0],
    [0, 1, f],
    [0, 1 - f, 1],
    [f, 0, 1],
    [1, 0, 1 - f],
  ];
  const [r, g, b] = table[sector].map((c) => Math.round(c * 255));
  return (r << 16) | (g << 8) | b;
}

/** Scales a 0xRRGGBB color towards black by an alpha factor (0..1). */
function scaleColor(color: number, alpha: number): number {
  const r = Math.round(((color >> 16) & 0xff) * alpha);
  const g = Math.round(((color >> 8) & 0xff) * alpha);
  const b = Math.round((color & 0xff) * alpha);
  return (r << 16) | (g << 8) | b;
}

export class SchimpfolinoModule implements Module {
  readonly name = "schimpfolino";
  private words: Record<string, string[]>;
  private font: FontInstance;
  private swear: Swear = { first: "", second: "" };
  private colors: [number, number] = [0xffffff, 0xffffff];
  private phase: "in" | "hold" | "out" = "in";
  private fadeFrame = 0;
  private holdStartedAt: number | null = null;

  constructor(dictionaryPath: string, font: FontInstance) {
    this.words = loadDictionary(dictionaryPath);
    this.font = font;
    this.regenerate();
  }

  /** New swear and new random colors for the next cycle. */
  private regenerate(): void {
    this.swear = this.generateSwear();
    this.colors = [randomVividColor(), randomVividColor()];
  }

  private randomFrom(key: string): string {
    const list = this.words[key];
    if (!list || !list.length) {
      throw new Error(`No words for "${key}" in the dictionary`);
    }
    return list[Math.floor(Math.random() * list.length)];
  }

  /** The original grammar: genus from eeprom1, endings from eeprom3/4/5. */
  generateSwear(): Swear {
    let first = this.randomFrom("eeprom1");
    const genus = Math.floor(Math.random() * 3);
    if (genus === 1) {
      first += "r"; // maskulinum
    } else if (genus === 2) {
      first += "s"; // neutrum
    } // 0 = femininum, no suffix

    let second = this.randomFrom("eeprom2");
    switch (genus) {
      case 0:
        second += this.randomFrom("eeprom3");
        break;
      case 1:
        second += this.randomFrom("eeprom4");
        break;
      case 2:
        second += this.randomFrom("eeprom5");
        break;
    }
    return { first, second };
  }

  currentSwear(): Swear {
    return this.swear;
  }

  async start(): Promise<void> {
    // dictionary is loaded in the constructor; nothing to fetch
  }

  /** Fast frames while fading, the 1 Hz hold otherwise. */
  preferredFrameMs(): number {
    return this.phase === "hold" ? 1000 : FADE_FRAME_MS;
  }

  /** 1 while held; fades 1 -> 0 (out) then 0 -> 1 (in) between swears. */
  private advancePhase(): number {
    if (this.phase === "hold") {
      // wall-clock hold: frames are not a time unit (see RotationModule)
      const now = Date.now();
      if (this.holdStartedAt === null) {
        this.holdStartedAt = now;
      } else if (now - this.holdStartedAt >= SWEAR_MS) {
        this.phase = "out";
        this.fadeFrame = 0;
      }
      return 1;
    }
    if (this.phase === "out") {
      const alpha = 1 - this.fadeFrame / FADE_FRAMES;
      this.fadeFrame++;
      if (this.fadeFrame >= FADE_FRAMES) {
        this.regenerate();
        this.phase = "in";
        this.fadeFrame = 0;
      }
      return alpha;
    }
    const alpha = this.fadeFrame / FADE_FRAMES;
    this.fadeFrame++;
    if (this.fadeFrame >= FADE_FRAMES) {
      this.phase = "hold";
      this.holdStartedAt = null;
    }
    return alpha;
  }

  draw(renderer: Renderer, area: DrawArea): void {
    const alpha = this.advancePhase();

    const oldColor = renderer.readFgColor();
    renderer.font(this.font);
    const lineSpacing = this.font.height() + 3;
    const startY = area.y + Math.max(0, Math.floor((area.height - 2 * lineSpacing) / 2));
    const lines: Array<[string, number]> = [
      [this.swear.first, startY],
      [this.swear.second, startY + lineSpacing],
    ];
    for (let i = 0; i < lines.length; i++) {
      const [text, y] = lines[i];
      const x = area.x + Math.max(0, Math.floor((area.width - this.font.stringWidth(text)) / 2));
      renderer.fgColor(scaleColor(this.colors[i], alpha)).drawText(text, x, y);
    }
    renderer.fgColor(oldColor);
  }
}
