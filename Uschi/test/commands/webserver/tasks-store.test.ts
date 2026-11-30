import { expect } from "chai";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  TasksStore,
  CHORE_KIDS,
  DEFAULT_PERSONS,
} from "../../../src/commands/webserver/tasks-store";

describe("TasksStore", () => {
  let file: string;

  beforeEach(() => {
    file = path.join(os.tmpdir(), `uschi-store-${Math.random().toString(36).slice(2)}.json`);
  });

  afterEach(() => {
    fs.rmSync(file, { force: true });
  });

  it("seeds the file with the person roster when it does not exist", () => {
    const store = new TasksStore(file);
    const data = store.read();
    expect(data.persons).to.deep.equal(DEFAULT_PERSONS);
    expect(data.chores).to.deep.equal({});
    expect(data.todos).to.deep.equal({});
    expect(JSON.parse(fs.readFileSync(file, "utf8")).persons).to.deep.equal(DEFAULT_PERSONS);
  });

  it("saves, reloads and clears the weekly chores", () => {
    const store = new TasksStore(file);
    store.saveChores({
      Mathilda: {
        required: ["Schreibtisch aufräumen", "TV-Bank Staubwischen"],
        optional: ["Klavier abwischen", ""],
      },
      Helena: { required: ["Bett machen"], optional: [] },
    });
    const saved = store.read();
    expect(saved.chores.Mathilda.required).to.deep.equal([
      "Schreibtisch aufräumen",
      "TV-Bank Staubwischen",
    ]);
    expect(saved.chores.Mathilda.optional).to.deep.equal(["Klavier abwischen"]); // empty trimmed away
    expect(saved.chores.Helena.required).to.deep.equal(["Bett machen"]);

    const cleared = store.clearChores();
    expect(cleared.chores).to.deep.equal({});
  });

  it("ignores chores for anyone but the two kids", () => {
    const store = new TasksStore(file);
    const saved = store.saveChores({
      Karina: { required: ["kochen"], optional: [] },
      Mathilda: { required: ["lesen"], optional: [] },
    });
    expect(Object.keys(saved.chores)).to.deep.equal(["Mathilda"]);
    expect(CHORE_KIDS).to.deep.equal(["Mathilda", "Helena"]);
  });

  it("adds, toggles and cleans up todos per person", () => {
    const store = new TasksStore(file);
    store.addTodo("Mathilda", "  Mathe Hausaufgaben  ");
    store.addTodo("Mathilda", "Zimmer aufräumen");
    store.addTodo("Karina", "Wäsche");

    let data = store.read();
    expect(data.todos.Mathilda.map((t) => t.text)).to.deep.equal([
      "Mathe Hausaufgaben",
      "Zimmer aufräumen",
    ]);
    expect(data.todos.Mathilda[0].done).to.be.false;

    store.toggleTodo("Mathilda", 2);
    data = store.read();
    expect(data.todos.Mathilda.find((t) => t.id === 2)?.done).to.be.true;

    store.cleanupTodos("Mathilda");
    data = store.read();
    expect(data.todos.Mathilda.map((t) => t.id)).to.deep.equal([1]);
    expect(data.todos.Karina.length).to.equal(1); // other lists untouched
  });

  it("saves and resets the monthly specials (bottles, Disney+)", () => {
    const store = new TasksStore(file);
    store.saveChores({ Mathilda: { required: ["lesen"], optional: [] } });

    const saved = store.saveMonthly({
      bottles: { person: "Mathilda", done: true },
      disneyPlus: { Mathilda: true, Helena: false },
    });
    expect(saved.monthly.bottles).to.deep.equal({ person: "Mathilda", done: true });
    expect(saved.monthly.disneyPlus).to.deep.equal({ Mathilda: true, Helena: false });

    const reset = store.newMonth();
    expect(reset.monthly.bottles).to.deep.equal({ person: "Mathilda", done: false });
    expect(reset.monthly.disneyPlus).to.deep.equal({ Mathilda: false, Helena: false });
  });

  it("rejects bottle persons outside the roster", () => {
    const store = new TasksStore(file);
    const saved = store.saveMonthly({
      bottles: { person: "Räuber Hotzenplotz", done: false },
      disneyPlus: {},
    });
    expect(saved.monthly.bottles.person).to.equal("");
  });

  it("fails loudly on a corrupt file instead of wiping the data", () => {
    fs.writeFileSync(file, "{corrupt json");
    const store = new TasksStore(file);
    expect(() => store.read()).to.throw();
    expect(fs.readFileSync(file, "utf8")).to.equal("{corrupt json"); // untouched
  });
});
