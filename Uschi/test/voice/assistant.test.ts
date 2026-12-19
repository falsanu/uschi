import { describe, it, expect, vi } from "vitest";
import { VoiceAssistant, ToolHost, chattinessFrom, systemPrompt, resolvePerson } from "../../src/voice/assistant";
import type { ChatMessage } from "../../src/voice/mistral-voice";

function fakeHost(overrides: Partial<ToolHost> = {}) {
  const todos: Record<string, Array<{ id: number; text: string; done: boolean }>> = { Jan: [] };
  const started: string[] = [];
  const host: ToolHost = {
    routes: () => ["hud", "campfire", "tasks"],
    startService: async (route) => {
      started.push(route);
      return true;
    },
    persons: () => ["Helena", "Mathilda", "Karina", "Jan"],
    listTodos: (person) => todos[person] ?? [],
    addTodo: (person, text) => {
      const list = (todos[person] ??= []);
      const todo = { id: list.length + 1, text, done: false };
      list.push(todo);
      return todo;
    },
    completeTodo: (person, id) => {
      const todo = (todos[person] ?? []).find((t) => t.id === id);
      if (!todo) throw new Error("no todo");
      todo.done = true;
      return todo;
    },
    status: () => ({ version: "2.5.0" }),
    sendMessage: () => true,
    ...overrides,
  };
  return { host, todos, started };
}

/** A scripted LLM: one reply per round. */
function scriptedMistral(replies: ChatMessage[]) {
  const seen: ChatMessage[][] = [];
  return {
    seen,
    configured: () => true,
    chat: vi.fn(async (messages: ChatMessage[]) => {
      seen.push(messages.map((m) => ({ ...m })));
      const reply = replies.shift();
      if (!reply) throw new Error("no more replies");
      return reply;
    }),
  };
}

describe("VoiceAssistant", () => {
  it("fast path: 'Uschi starte Wetter' starts hud without an LLM call", async () => {
    const { host, started } = fakeHost();
    const mistral = scriptedMistral([]);
    const result = await new VoiceAssistant(mistral, host).handle("Uschi starte Wetter");
    expect(result.via).toBe("fastpath");
    expect(started).toEqual(["hud"]);
    expect(mistral.chat).not.toHaveBeenCalled();
  });

  it("fast path works without a Mistral key (offline)", async () => {
    const { host, started } = fakeHost();
    const result = await new VoiceAssistant({ configured: () => false, chat: vi.fn() }, host).handle(
      "starte Lagerfeuer"
    );
    expect(result.via).toBe("fastpath");
    expect(started).toEqual(["campfire"]);
  });

  it("LLM tool call: add_todo(Jan, Milch) lands in the store, the answer is the model's text", async () => {
    const { host, todos } = fakeHost();
    const mistral = scriptedMistral([
      {
        role: "assistant",
        content: "",
        tool_calls: [{ id: "c1", function: { name: "add_todo", arguments: '{"person":"Jans","text":"Milch"}' } }],
      },
      { role: "assistant", content: "Milch steht jetzt auf Jans Liste." },
    ]);
    const result = await new VoiceAssistant(mistral, host).handle("Uschi füge Milch zu Jans Todo-Liste hinzu");
    expect(todos.Jan).toEqual([{ id: 1, text: "Milch", done: false }]);
    expect(result).toMatchObject({ via: "llm", reply: "Milch steht jetzt auf Jans Liste." });
    expect(result.actions[0]).toMatchObject({ tool: "add_todo", ok: true });
    // the tool result went back to the model with the call id
    const toolMessage = mistral.seen[1].find((m) => m.role === "tool");
    expect(toolMessage).toMatchObject({ tool_call_id: "c1", name: "add_todo" });
  });

  it("reports unknown persons and services back to the model instead of throwing", async () => {
    const { host } = fakeHost();
    const assistant = new VoiceAssistant(scriptedMistral([]), host);
    expect(await assistant.runTool("add_todo", { person: "Oma", text: "x" })).toMatchObject({ ok: false });
    expect(await assistant.runTool("start_service", { name: "raketen" })).toMatchObject({ ok: false });
    expect(await assistant.runTool("nope", {})).toMatchObject({ ok: false });
  });

  it("answers in plain text when the LLM fails", async () => {
    const { host } = fakeHost();
    const mistral = { configured: () => true, chat: vi.fn(async () => Promise.reject(new Error("offline"))) };
    const result = await new VoiceAssistant(mistral, host).handle("Wie spät ist es?");
    expect(result.via).toBe("error");
    expect(result.reply).toMatch(/Verbindung/);
  });

  it("stops a tool loop that never ends", async () => {
    const { host } = fakeHost();
    const loop: ChatMessage = {
      role: "assistant",
      content: "",
      tool_calls: [{ id: "x", function: { name: "get_status", arguments: "{}" } }],
    };
    const mistral = scriptedMistral([loop, loop, loop, loop, loop]);
    const result = await new VoiceAssistant(mistral, host).handle("Status?");
    expect(mistral.chat).toHaveBeenCalledTimes(4);
    expect(result.reply).toBeTruthy();
  });
});

describe("persona", () => {
  it("defaults to knapp and puts the chattiness into the system prompt", () => {
    expect(chattinessFrom(undefined)).toBe("knapp");
    expect(chattinessFrom("Lustig")).toBe("lustig");
    expect(chattinessFrom("ausfuehrlich")).toBe("ausführlich");
    expect(systemPrompt("knapp", ["Jan"], ["hud"])).toMatch(/ein bis zwei kurze Sätze/);
    expect(systemPrompt("lustig", ["Jan"], ["hud"])).toMatch(/Witz/);
    expect(systemPrompt("knapp", ["Jan"], ["hud"])).toMatch(/Behaupte nie/);
  });

  it("matches person names loosely", () => {
    expect(resolvePerson("jans", ["Jan", "Helena"])).toBe("Jan");
    expect(resolvePerson("HELENA", ["Jan", "Helena"])).toBe("Helena");
    expect(resolvePerson("Oma", ["Jan"])).toBeNull();
  });
});
