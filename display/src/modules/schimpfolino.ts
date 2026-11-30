import * as fs from "fs";
import * as path from "path";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";

/**
 * Schimpfolino: the swear-word generator, ported from the original
 * Schimpfolino child. Grammar and dictionary format are unchanged; the
 * display child's header already shows the clock, so this module draws
 * only the swear lines.
 */

const SWEAR_MS = 5000; // wall-clock, frame-rate independent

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

export class SchimpfolinoModule implements Module {
  readonly name = "schimpfolino";
  private words: Record<string, string[]>;
  private font: FontInstance;
  private swear: Swear = { first: "", second: "" };
  private lastSwearAt: number | null = null;

  constructor(dictionaryPath: string, font: FontInstance) {
    this.words = loadDictionary(dictionaryPath);
    this.font = font;
    this.swear = this.generateSwear();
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

  draw(renderer: Renderer, area: DrawArea): void {
    // wall-clock regeneration: frames are not a time unit (see RotationModule)
    const now = Date.now();
    if (this.lastSwearAt === null) {
      this.lastSwearAt = now;
    } else if (now - this.lastSwearAt >= SWEAR_MS) {
      this.swear = this.generateSwear();
      this.lastSwearAt = now;
    }

    const oldColor = renderer.readFgColor();
    renderer.fgColor(0xffffff).font(this.font);
    const lineSpacing = this.font.height() + 3;
    const startY = area.y + Math.max(0, Math.floor((area.height - 2 * lineSpacing) / 2));
    renderer.drawText(this.swear.first, area.x + 10, startY);
    renderer.drawText(this.swear.second, area.x + 10, startY + lineSpacing);
    renderer.fgColor(oldColor);
  }
}
