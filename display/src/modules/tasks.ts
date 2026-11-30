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

export interface TasksData {
  persons: string[];
  chores: Record<string, ChoreSet>;
  todos: Record<string, Todo[]>;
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

  /** Weekly chores: Mathilda left, Helena right, 2+2 tasks each. */
  private drawChores(renderer: Renderer, area: DrawArea): void {
    const halfWidth = Math.floor((area.width - 4) / 2);
    CHORE_KIDS.forEach((kid, i) => {
      this.drawChoreColumn(renderer, area, kid, area.x + i * (halfWidth + 4), halfWidth);
    });
  }

  private drawChoreColumn(
    renderer: Renderer,
    area: DrawArea,
    kid: string,
    x: number,
    width: number
  ): void {
    let y = area.y;
    renderer.font(this.fonts.titleFont).fgColor(0xffffff);
    renderer.drawText(kid, x, y);
    y += this.fonts.titleFont.height() + 2;

    const set = this.data?.chores?.[kid];
    const sections: Array<{ color: number; entries: string[] }> = [
      { color: REQUIRED_COLOR, entries: set?.required ?? [] },
      { color: OPTIONAL_COLOR, entries: set?.optional ?? [] },
    ];
    for (const section of sections) {
      for (const entry of section.entries) {
        const lines = wrapText(entry, this.fonts.smallFont, width);
        for (const line of lines) {
          if (y + this.fonts.smallFont.height() > area.y + area.height) {
            return; // cut, no scrolling
          }
          renderer.font(this.fonts.smallFont).fgColor(section.color);
          renderer.drawText(line, x, y);
          y += this.fonts.smallFont.height() + 1;
        }
        y += 1; // small gap between tasks
      }
    }
  }

  /** One person's todo list: open on top (white), done below (gray). */
  private drawTodos(renderer: Renderer, area: DrawArea, person: string): void {
    let y = area.y;
    renderer.font(this.fonts.titleFont).fgColor(0xffffff);
    renderer.drawText(person, area.x, y);
    y += this.fonts.titleFont.height() + 2;

    const todos = this.data?.todos?.[person] ?? [];
    const groups: Array<{ color: number; todos: Todo[] }> = [
      { color: 0xffffff, todos: todos.filter((t) => !t.done) },
      { color: DONE_COLOR, todos: todos.filter((t) => t.done) },
    ];
    for (const group of groups) {
      for (const todo of group.todos) {
        y = this.drawTodoLines(renderer, area, todo.text, group.color, y);
        if (y === -1) {
          return; // cut, no scrolling
        }
      }
    }
  }

  /** Draws the wrapped lines of one todo; -1 when the area is full. */
  private drawTodoLines(
    renderer: Renderer,
    area: DrawArea,
    text: string,
    color: number,
    y: number
  ): number | -1 {
    const lines = wrapText(text, this.fonts.textFont, area.width - 4);
    for (const line of lines) {
      if (y + this.fonts.textFont.height() > area.y + area.height) {
        return -1;
      }
      renderer.font(this.fonts.textFont).fgColor(color);
      renderer.drawText(line, area.x + 2, y);
      y += this.fonts.textFont.height() + 1;
    }
    return y;
  }
}
