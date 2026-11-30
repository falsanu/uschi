import * as fs from "fs";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";
import { wrapText } from "@uschi/shared";

/**
 * Tasks: the family feature from #33. One wall-clock rotation of
 * "pages" (ADR-0002: 15 s each): the weekly chores split screen
 * (Mathilda left, Helena right - 2 required in white, 2 optional in
 * green) followed by one page per person with todos (open on top,
 * done below in gray). With choresOnly the module shows just the chores
 * screen - that instance is the extra child in the hudschool rotation.
 *
 * The data comes from data/tasks.json, mutated at runtime by the
 * webserver (REST API). Reload is mtime-cached and guarded: a missing
 * or corrupt file keeps the last data and can never kill the display
 * child (ADR-0001 / #17).
 */

const PAGE_MS = 15000; // 15 s per family page (grilling #33)

// colors are preliminary (grilling #33: "noch nicht festgelegt") and
// exist as constants so they are a one-line change
export const REQUIRED_COLOR = 0xffffff; // Pflichtaufgaben
export const OPTIONAL_COLOR = 0x00ff00; // freiwillige Aufgaben
export const DONE_COLOR = 0x555555; // erledigte Todos: grau statt Durchstreichen

/** The two kids with weekly chores - split screen order: left, right. */
const CHORE_KIDS = ["Mathilda", "Helena"];

export interface ChoreSet {
  required: string[];
  optional: string[];
}

export interface Todo {
  id: number;
  text: string;
  done: boolean;
}

/** Monthly specials: bottle duty (assigned person) and Disney+ per kid. */
export interface MonthlyData {
  bottles: { person: string; done: boolean };
  disneyPlus: Record<string, boolean>;
}

export interface TasksData {
  persons: string[];
  chores: Record<string, ChoreSet>;
  todos: Record<string, Todo[]>;
  monthly?: MonthlyData;
}

export class TasksModule implements Module {
  readonly name: string;
  private dataFile: string;
  private fonts: { titleFont: FontInstance; textFont: FontInstance; smallFont: FontInstance };
  private choresOnly: boolean;
  private data: TasksData | null = null;
  private lastMtimeMs = 0;
  private startedAt: number | null = null;
  private loggedReadFailure = false;

  constructor(
    name: string,
    dataFile: string,
    fonts: { titleFont: FontInstance; textFont: FontInstance; smallFont: FontInstance },
    options: { choresOnly?: boolean } = {}
  ) {
    this.name = name;
    this.dataFile = dataFile;
    this.fonts = fonts;
    this.choresOnly = options.choresOnly ?? false;
  }

  async start(): Promise<void> {
    // data is read lazily per draw with an mtime cache - the file
    // changes at runtime and every draw must be cheap
  }

  /** mtime-cached reload; failures keep the last data, logged once. */
  private reload(): void {
    try {
      const mtime = fs.statSync(this.dataFile).mtimeMs;
      if (mtime !== this.lastMtimeMs) {
        this.data = JSON.parse(fs.readFileSync(this.dataFile, "utf8")) as TasksData;
        this.lastMtimeMs = mtime;
      }
      this.loggedReadFailure = false;
    } catch (error: any) {
      if (!this.loggedReadFailure) {
        this.loggedReadFailure = true;
        console.error("[Tasks] read failed, keeping last data:", error?.message ?? error);
      }
    }
  }

  /** "chores" plus one page per person that has todos (roster order). */
  private pages(): Array<"chores" | string> {
    if (!this.data) {
      return [];
    }
    if (this.choresOnly) {
      return ["chores"];
    }
    const personPages = (this.data.persons ?? []).filter(
      (person) => (this.data!.todos[person] ?? []).length > 0
    );
    return ["chores", ...personPages];
  }

  draw(renderer: Renderer, area: DrawArea): void {
    this.reload();
    if (!this.data) {
      return; // nothing ever loaded: the page stays dark
    }
    const pages = this.pages();
    if (!pages.length) {
      return;
    }
    const now = Date.now();
    if (this.startedAt === null) {
      this.startedAt = now;
    }
    const index = Math.floor((now - this.startedAt) / PAGE_MS) % pages.length;
    const page = pages[index];
    if (page === "chores") {
      this.drawChores(renderer, area);
    } else {
      this.drawTodos(renderer, area, page);
    }
  }

  /** Weekly chores: centered title, middle separator, two centered columns,
   * Disney+ pinned at each column bottom, bottle duty pinned full-width. */
  private drawChores(renderer: Renderer, area: DrawArea): void {
    const halfWidth = Math.floor((area.width - 4) / 2);
    const midX = area.x + Math.floor(area.width / 2);
    const contentY = area.y + this.fonts.titleFont.height() + 1;
    // the last 8 px stay free for the full-width bottle duty line
    const columnsBottom = area.y + area.height - 9;

    const title = "Wochenaufgaben";
    renderer.font(this.fonts.titleFont).fgColor(0xffffff);
    renderer.drawText(
      title,
      area.x + Math.max(0, Math.floor((area.width - this.fonts.titleFont.stringWidth(title)) / 2)),
      area.y
    );
    // separator between the two halves, below the title
    renderer.drawLine(midX, contentY, midX, area.y + area.height - 1);

    CHORE_KIDS.forEach((kid, i) => {
      this.drawChoreColumn(renderer, area, kid, area.x + i * (halfWidth + 4), halfWidth, contentY, columnsBottom);
    });
    this.drawBottleDuty(renderer, area);
  }

  private drawChoreColumn(
    renderer: Renderer,
    area: DrawArea,
    kid: string,
    x: number,
    width: number,
    y: number,
    bottom: number
  ): void {
    renderer.font(this.fonts.titleFont).fgColor(0xffffff);
    renderer.drawText(
      kid,
      x + Math.max(0, Math.floor((width - this.fonts.titleFont.stringWidth(kid)) / 2)),
      y
    );
    y += this.fonts.titleFont.height() + 1;

    const set = this.data?.chores?.[kid];
    const sections: Array<{ color: number; entries: string[] }> = [
      { color: REQUIRED_COLOR, entries: set?.required ?? [] },
      { color: OPTIONAL_COLOR, entries: set?.optional ?? [] },
    ];
    for (const section of sections) {
      for (const entry of section.entries) {
        const lines = wrapText(entry, this.fonts.smallFont, width);
        for (const line of lines) {
          if (y + this.fonts.smallFont.height() > bottom) {
            return this.drawDisneyPlus(renderer, kid, x, width, bottom, y);
          }
          renderer.font(this.fonts.smallFont).fgColor(section.color);
          renderer.drawText(
            line,
            x + Math.max(0, Math.floor((width - this.fonts.smallFont.stringWidth(line)) / 2)),
            y
          );
          y += this.fonts.smallFont.height() + 1;
        }
        y += 1; // small gap between tasks
      }
    }
    this.drawDisneyPlus(renderer, kid, x, width, bottom, y);
  }

  /** "Disney+ [square]" pinned to the column bottom (paid = filled). */
  private drawDisneyPlus(
    renderer: Renderer,
    kid: string,
    x: number,
    width: number,
    bottom: number,
    y: number
  ): void {
    if (y + this.fonts.smallFont.height() > bottom) {
      return; // no space left even for the Disney+ line
    }
    const paid = this.data?.monthly?.disneyPlus?.[kid] ?? false;
    const text = "Disney+";
    const groupWidth = 5 + 2 + this.fonts.smallFont.stringWidth(text);
    const gx = x + Math.max(0, Math.floor((width - groupWidth) / 2));
    this.drawSquare(renderer, gx, y, paid, 0xffffff);
    renderer.font(this.fonts.smallFont).fgColor(0xffffff);
    renderer.drawText(text, gx + 7, y);
  }

  /** Full-width "Flaschen: NAME [square]" in the bottom strip. */
  private drawBottleDuty(renderer: Renderer, area: DrawArea): void {
    const bottles = this.data?.monthly?.bottles;
    if (!bottles?.person) {
      return; // nobody assigned yet
    }
    const y = area.y + area.height - 7;
    const text = `Flaschen: ${bottles.person}`;
    const groupWidth = 5 + 2 + this.fonts.smallFont.stringWidth(text);
    const gx = area.x + Math.max(0, Math.floor((area.width - groupWidth) / 2));
    this.drawSquare(renderer, gx, y, bottles.done, 0xffffff);
    renderer.font(this.fonts.smallFont).fgColor(0xffffff);
    renderer.drawText(text, gx + 7, y);
  }

  /** One person's todo list: centered "Todos NAME" page title, then the
   * entries with a square checkbox each - outline while open, filled when done. */
  private drawTodos(renderer: Renderer, area: DrawArea, person: string): void {
    const title = `Todos ${person}`;
    renderer.font(this.fonts.titleFont).fgColor(0xffffff);
    renderer.drawText(
      title,
      area.x + Math.max(0, Math.floor((area.width - this.fonts.titleFont.stringWidth(title)) / 2)),
      area.y
    );
    let y = area.y + this.fonts.titleFont.height() + 2;

    const todos = this.data?.todos?.[person] ?? [];
    const groups: Array<{ color: number; todos: Todo[] }> = [
      { color: 0xffffff, todos: todos.filter((t) => !t.done) },
      { color: DONE_COLOR, todos: todos.filter((t) => t.done) },
    ];
    for (const group of groups) {
      for (const todo of group.todos) {
        y = this.drawTodoEntry(renderer, area, todo, group.color, y);
        if (y === -1) {
          return; // cut, no scrolling
        }
      }
    }
  }

  /** One todo: square checkbox + indented wrapped text; -1 when full. */
  private drawTodoEntry(
    renderer: Renderer,
    area: DrawArea,
    todo: Todo,
    color: number,
    y: number
  ): number | -1 {
    const indent = 6; // checkbox square + gap
    const lines = wrapText(todo.text, this.fonts.textFont, area.width - 4 - indent);
    if (!lines.length || y + this.fonts.textFont.height() > area.y + area.height) {
      return -1;
    }
    this.drawSquare(renderer, area.x + 2, y + 1, todo.done, color);
    for (const line of lines) {
      if (y + this.fonts.textFont.height() > area.y + area.height) {
        return -1;
      }
      renderer.font(this.fonts.textFont).fgColor(color);
      renderer.drawText(line, area.x + 2 + indent, y);
      y += this.fonts.textFont.height() + 1;
    }
    return y + 1; // small gap between todos
  }

  /** 5x5 checkbox: outline while open, filled when done. */
  private drawSquare(
    renderer: Renderer,
    x: number,
    y: number,
    filled: boolean,
    color: number
  ): void {
    renderer.fgColor(color);
    if (filled) {
      for (let px = 0; px < 5; px++) {
        for (let py = 0; py < 5; py++) {
          renderer.setPixel(x + px, y + py);
        }
      }
    } else {
      renderer.drawRect(x, y, 5, 5);
    }
  }
}
