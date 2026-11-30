import { afterEach, describe, expect, it, vi } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { MemoryRenderer } from "@uschi/renderer";
import { TasksModule, TasksData, DONE_COLOR, BOTTLE_COLOR, DISNEY_COLOR } from "../src/modules/tasks";

const fonts = {
  titleFont: { stringWidth: (t: string) => t.length * 8, height: () => 16 },
  textFont: { stringWidth: (t: string) => t.length * 5, height: () => 8 },
  smallFont: { stringWidth: (t: string) => t.length * 4, height: () => 6 },
  nameFont: { stringWidth: (t: string) => t.length * 6, height: () => 12 },
};
const area = { x: 3, y: 27, width: 186, height: 82 };

function sampleData(): TasksData {
  return {
    persons: ["Helena", "Mathilda", "Karina", "Jan"],
    chores: {
      Mathilda: {
        required: ["Schreibtisch aufräumen", "TV-Bank Staubwischen"],
        optional: ["Klavier abwischen", "Müllen rausbringen"],
      },
      Helena: { required: ["Bett machen"], optional: ["Blumen gießen"] },
    },
    todos: {
      Mathilda: [
        { id: 1, text: "Mathe Hausaufgaben", done: false },
        { id: 2, text: "Zimmer aufräumen", done: true },
      ],
      Karina: [{ id: 1, text: "Wäsche", done: false }],
    },
    monthly: {
      bottles: { person: "Mathilda", done: true },
      disneyPlus: { Mathilda: true, Helena: false },
    },
  };
}

function writeTemp(data: TasksData | string): string {
  const file = path.join(os.tmpdir(), `uschi-tasks-${Math.random().toString(36).slice(2)}.json`);
  fs.writeFileSync(file, typeof data === "string" ? data : JSON.stringify(data));
  return file;
}

const started: TasksModule[] = [];
async function startModule(file: string, choresOnly = false): Promise<TasksModule> {
  const module = new TasksModule("tasks", file, fonts, { choresOnly });
  await module.start();
  started.push(module);
  return module;
}

afterEach(() => {
  started.length = 0;
  for (const file of fs.readdirSync(os.tmpdir())) {
    if (file.startsWith("uschi-tasks-")) {
      fs.rmSync(path.join(os.tmpdir(), file), { force: true });
    }
  }
});

describe("TasksModule", () => {
  it("draws the chores split screen: title, both kids, task texts", async () => {
    const file = writeTemp(sampleData());
    const module = await startModule(file);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    const drawn = renderer.textOps.map((op) => op.text);
    expect(drawn).toContain("Wochenaufgaben");
    expect(drawn).toContain("Mathilda");
    expect(drawn).toContain("Helena");
    expect(drawn).toContain("Schreibtisch aufräumen");
    expect(drawn).toContain("Klavier abwischen");
    expect(drawn).toContain("Blumen gießen");
  });

  it("centers the kids in their halves, separator from below the title down", async () => {
    const file = writeTemp(sampleData());
    const module = await startModule(file);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    const halfWidth = Math.floor((area.width - 4) / 2);
    const mathilda = renderer.textOps.find((op) => op.text === "Mathilda");
    const helena = renderer.textOps.find((op) => op.text === "Helena");
    expect(mathilda?.x).toBe(
      area.x + Math.floor((halfWidth - fonts.nameFont.stringWidth("Mathilda")) / 2)
    );
    expect(helena?.x).toBe(
      area.x + halfWidth + 4 + Math.floor((halfWidth - fonts.nameFont.stringWidth("Helena")) / 2)
    );
    // vertical separator between the halves, below the title
    const midX = area.x + Math.floor(area.width / 2);
    expect(renderer.pixel(midX, area.y + 40)).not.toBe(0);
    expect(renderer.pixel(midX, area.y + area.height - 1)).not.toBe(0);
    // task lines are centered, not left-aligned
    const task = renderer.textOps.find((op) => op.text === "Bett machen");
    expect(task?.x).toBe(
      area.x + halfWidth + 4 + Math.floor((halfWidth - fonts.smallFont.stringWidth("Bett machen")) / 2)
    );
  });

  it("rotates to the personal todo pages after 15 seconds per page", async () => {
    const file = writeTemp(sampleData());
    const module = await startModule(file);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(0);
      const chores = new MemoryRenderer();
      module.draw(chores, area as any);
      expect(chores.textOps.map((op) => op.text)).toContain("Schreibtisch aufräumen");

      // page 2: Mathilda's todos (persons in roster order, Karina after her)
      vi.setSystemTime(15000);
      const todos = new MemoryRenderer();
      module.draw(todos, area as any);
      const drawn = todos.textOps.map((op) => op.text);
      expect(drawn).toContain("Todos Mathilda");
      expect(drawn).toContain("Mathe Hausaufgaben");

      // Karina's page
      vi.setSystemTime(30000);
      const karina = new MemoryRenderer();
      module.draw(karina, area as any);
      expect(karina.textOps.map((op) => op.text)).toContain("Wäsche");
    } finally {
      vi.useRealTimers();
    }
  });

  it("draws done todos in gray after the open ones", async () => {
    const file = writeTemp(sampleData());
    const module = await startModule(file);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(0);
      module.draw(new MemoryRenderer(), area as any); // starts the rotation clock
      vi.setSystemTime(15000); // Mathilda's page: one open, one done
      const renderer = new MemoryRenderer();
      module.draw(renderer, area as any);
      const drawn = renderer.textOps.map((op) => op.text);
      expect(drawn.indexOf("Mathe Hausaufgaben")).toBeLessThan(
        drawn.indexOf("Zimmer aufräumen")
      );
      // the last drawn line is the gray done todo
      expect(renderer.readFgColor()).toBe(DONE_COLOR);
    } finally {
      vi.useRealTimers();
    }
  });

  it("cuts todos that do not fit instead of scrolling", async () => {
    const data = sampleData();
    data.todos.Mathilda = Array.from({ length: 30 }, (_, i) => ({
      id: i + 1,
      text: `Todo Nummer ${i + 1}`,
      done: false,
    }));
    const file = writeTemp(data);
    const module = await startModule(file);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(0);
      module.draw(new MemoryRenderer(), area as any); // start the rotation clock
      vi.setSystemTime(15000); // Mathilda's todo page with 30 entries
      const renderer = new MemoryRenderer();
      module.draw(renderer, area as any);
      const todoLines = renderer.textOps.filter((op) => op.y > area.y + 18).length;
      expect(todoLines).toBeLessThan(30); // not everything fits, and that is fine
      expect(renderer.textOps.every((op) => op.y + 8 <= area.y + area.height)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("draws an outline square before open todos and a filled one for done", async () => {
    const file = writeTemp(sampleData());
    const module = await startModule(file);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(0);
      module.draw(new MemoryRenderer(), area as any); // start the rotation clock
      vi.setSystemTime(15000); // Mathilda's page: one open todo, then one done
      const renderer = new MemoryRenderer();
      module.draw(renderer, area as any);
      expect(renderer.textOps.map((op) => op.text)).toContain("Todos Mathilda");

      const x = area.x + 2;
      const firstSquareTop = area.y + 16 + 2 + 1; // below the page title
      // open todo: outline square - corner lit, center dark
      expect(renderer.pixel(x, firstSquareTop)).not.toBe(0);
      expect(renderer.pixel(x + 2, firstSquareTop + 2)).toBe(0);
      // done todo: filled square (center lit), one entry lower
      const doneSquareTop = firstSquareTop + 10;
      expect(renderer.pixel(x + 2, doneSquareTop + 2)).not.toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("draws the monthly squares at the separator: green bottles, blue Disney+", async () => {
    const file = writeTemp(sampleData());
    const module = await startModule(file);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);

    const midX = area.x + Math.floor(area.width / 2);
    const nameY = area.y + 16 + 1 + 5; // 5 px below the kids' names
    const leftX = midX - 4; // Mathilda's side, 1 px gap to the separator
    const rightX = midX + 2; // Helena's side
    const disneyY = nameY + 4; // stacked below the bottle square

    // Mathilda: bottle duty assigned and done -> filled green square (3x3)
    expect(renderer.pixel(leftX, nameY)).toBe(BOTTLE_COLOR);
    expect(renderer.pixel(leftX + 1, nameY + 1)).toBe(BOTTLE_COLOR);
    // Mathilda: Disney+ paid -> filled blue square in Uschi blue below
    expect(renderer.pixel(leftX + 1, disneyY + 1)).toBe(DISNEY_COLOR);
    // Helena: not the bottle person -> no green square
    expect(renderer.pixel(rightX + 1, nameY + 1)).toBe(0);
    // Helena: Disney+ unpaid -> blue outline (corner lit, center dark)
    expect(renderer.pixel(rightX, disneyY)).toBe(DISNEY_COLOR);
    expect(renderer.pixel(rightX + 1, disneyY + 1)).toBe(0);
  });

  it("draws an open green bottle square as outline when the duty is not done", async () => {
    const data = sampleData();
    data.monthly = {
      bottles: { person: "Helena", done: false },
      disneyPlus: { Mathilda: false, Helena: false },
    };
    const file = writeTemp(data);
    const module = await startModule(file);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    const midX = area.x + Math.floor(area.width / 2);
    const rightX = midX + 2;
    const nameY = area.y + 16 + 1 + 5; // 5 px below the kids' names
    // assigned to Helena, not done: outline -> corner green, center dark
    expect(renderer.pixel(rightX, nameY)).toBe(BOTTLE_COLOR);
    expect(renderer.pixel(rightX + 1, nameY + 1)).toBe(0);
    // Mathilda's side: no bottle square, blue outline only
    expect(renderer.pixel(midX - 4 + 1, nameY + 1)).toBe(0);
  });

  it("keeps the last data when the file becomes unreadable", async () => {
    const file = writeTemp(sampleData());
    const module = await startModule(file);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).toContain("Schreibtisch aufräumen");

    fs.writeFileSync(file, "{corrupt json");
    const after = new MemoryRenderer();
    module.draw(after, area as any);
    expect(after.textOps.map((op) => op.text)).toContain("Schreibtisch aufräumen");
  });

  it("draws nothing while no data was ever loaded", async () => {
    const file = path.join(os.tmpdir(), "uschi-tasks-never.json");
    const module = await startModule(file);
    const renderer = new MemoryRenderer();
    expect(() => module.draw(renderer, area as any)).not.toThrow();
    expect(renderer.textOps).toEqual([]);
  });

  it("choresOnly never rotates to the todo pages", async () => {
    const file = writeTemp(sampleData());
    const module = await startModule(file, true);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(15000);
      const renderer = new MemoryRenderer();
      module.draw(renderer, area as any);
      const drawn = renderer.textOps.map((op) => op.text);
      expect(drawn).toContain("Schreibtisch aufräumen"); // still the chores screen
      expect(drawn).not.toContain("Mathe Hausaufgaben");
    } finally {
      vi.useRealTimers();
    }
  });

  it("picks up file changes on the next draw", async () => {
    const file = writeTemp(sampleData());
    const module = await startModule(file);
    const renderer = new MemoryRenderer();
    module.draw(renderer, area as any);
    expect(renderer.textOps.map((op) => op.text)).not.toContain("Spielzeug sortieren");

    const data = sampleData();
    data.chores.Mathilda.required.push("Spielzeug sortieren");
    fs.writeFileSync(file, JSON.stringify(data));
    const after = new MemoryRenderer();
    module.draw(after, area as any);
    expect(after.textOps.map((op) => op.text)).toContain("Spielzeug sortieren");
  });
});
