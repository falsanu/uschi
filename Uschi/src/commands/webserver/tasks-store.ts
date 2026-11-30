import * as fs from "fs";
import * as path from "path";

/**
 * The tasks store: family chores (weekly, per kid) and personal todo
 * lists (per person), persisted as one JSON file. Deliberately no
 * database - the data is tiny and human-readable JSON is the backup.
 *
 * The file lives in the deploy-excluded data/ directory: it is mutated
 * at runtime on the Pi (via the frontend), so a deploy must never
 * overwrite it. The store seeds the file with the person roster when it
 * does not exist; a corrupt file is NEVER wiped (that would destroy
 * todos on a transient write error) - callers get the error instead.
 */

export interface ChoreSet {
  required: string[];
  optional: string[];
}

export interface Todo {
  id: number;
  text: string;
  done: boolean;
}

/** Monthly specials (#33 follow-up): bottle duty (assigned person) and
 * the per-kid Disney+ payment - reset together via the "Neuer Monat" button. */
export interface MonthlyData {
  bottles: { person: string; done: boolean };
  disneyPlus: Record<string, boolean>;
}

export interface TasksData {
  persons: string[];
  chores: Record<string, ChoreSet>;
  todos: Record<string, Todo[]>;
  monthly: MonthlyData;
}

/** The two kids with weekly chores (the split screen shows exactly them). */
export const CHORE_KIDS = ["Mathilda", "Helena"];
export const DEFAULT_PERSONS = ["Helena", "Mathilda", "Karina", "Jan"];

export class TasksStore {
  constructor(private filePath: string) {}

  /** The full data, seeded with defaults when the file does not exist. */
  read(): TasksData {
    try {
      const data = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
      return {
        persons:
          Array.isArray(data.persons) && data.persons.length
            ? data.persons.map((p: unknown) => String(p))
            : [...DEFAULT_PERSONS],
        chores: data.chores ?? {},
        todos: data.todos ?? {},
        monthly: {
          bottles: {
            person: String(data.monthly?.bottles?.person ?? ""),
            done: Boolean(data.monthly?.bottles?.done),
          },
          disneyPlus: Object.fromEntries(
            CHORE_KIDS.map((kid) => [kid, Boolean(data.monthly?.disneyPlus?.[kid])])
          ),
        },
      };
    } catch (error: any) {
      if (error?.code === "ENOENT") {
        const seed: TasksData = {
          persons: [...DEFAULT_PERSONS],
          chores: {},
          todos: {},
          monthly: {
            bottles: { person: "", done: false },
            disneyPlus: Object.fromEntries(CHORE_KIDS.map((kid) => [kid, false])),
          },
        };
        this.write(seed);
        return seed;
      }
      throw error; // corrupt file: never wipe, let the caller fail loudly
    }
  }

  write(data: TasksData): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    // write-then-rename: the display child reads this file concurrently
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
    fs.renameSync(tmp, this.filePath);
  }

  /** Replaces the chore texts. Only the two kids, 2 required + 2 optional. */
  saveChores(input: Record<string, ChoreSet>): TasksData {
    const data = this.read();
    const chores: Record<string, ChoreSet> = {};
    for (const kid of CHORE_KIDS) {
      const set = input[kid];
      if (!set) {
        continue;
      }
      chores[kid] = {
        required: (set.required ?? []).slice(0, 2).map((t) => String(t).trim()).filter(Boolean),
        optional: (set.optional ?? []).slice(0, 2).map((t) => String(t).trim()).filter(Boolean),
      };
    }
    data.chores = chores;
    this.write(data);
    return data;
  }

  /** "Neue Woche": empties the chore texts (and nothing else). */
  clearChores(): TasksData {
    const data = this.read();
    data.chores = {};
    this.write(data);
    return data;
  }

  addTodo(person: string, text: string): TasksData {
    const data = this.read();
    const trimmed = text.trim();
    if (!trimmed) {
      throw new Error("empty todo");
    }
    const list = data.todos[person] ?? [];
    const nextId = list.reduce((max, todo) => Math.max(max, todo.id), 0) + 1;
    list.push({ id: nextId, text: trimmed, done: false });
    data.todos[person] = list;
    this.write(data);
    return data;
  }

  toggleTodo(person: string, id: number): TasksData {
    const data = this.read();
    const todo = (data.todos[person] ?? []).find((t) => t.id === id);
    if (!todo) {
      throw new Error(`no todo ${id} for ${person}`);
    }
    todo.done = !todo.done;
    this.write(data);
    return data;
  }

  /** Replaces the monthly specials (bottle duty, Disney+ per kid). */
  saveMonthly(input: { bottles: { person: string; done: boolean }; disneyPlus: Record<string, boolean> }): TasksData {
    const data = this.read();
    const person = data.persons.includes(input.bottles.person) ? input.bottles.person : "";
    const disneyPlus = Object.fromEntries(
      CHORE_KIDS.map((kid) => [kid, Boolean(input.disneyPlus?.[kid])])
    );
    data.monthly = { bottles: { person, done: Boolean(input.bottles?.done) }, disneyPlus };
    this.write(data);
    return data;
  }

  /** "Neuer Monat": resets the monthly checkboxes; the bottle person stays. */
  newMonth(): TasksData {
    const data = this.read();
    data.monthly.bottles.done = false;
    data.monthly.disneyPlus = Object.fromEntries(
      CHORE_KIDS.map((kid) => [kid, false])
    );
    this.write(data);
    return data;
  }

  /** Removes the done todos of one person; open todos stay. */
  cleanupTodos(person: string): TasksData {
    const data = this.read();
    data.todos[person] = (data.todos[person] ?? []).filter((t) => !t.done);
    this.write(data);
    return data;
  }
}
