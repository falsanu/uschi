import { matchFastPath } from "./fast-path.js";
import { describeModules, routeFor } from "./modules.js";
import type { ChatMessage, MistralVoice, ToolCall, ToolDefinition } from "./mistral-voice.js";

/**
 * VoiceAssistant (#2): turns one transcribed utterance into an answer.
 * 1) fast path ("starte X", local, offline-safe), 2) otherwise the LLM
 * with tool calling, the host executes the tools against its own stores
 * and services, 3) the answer text goes back to the caller, who speaks it
 * and shows it on the matrix. Never throws: every failure becomes a
 * spoken/shown answer.
 */

/** What the LLM may do - thin wrappers around the existing routes. */
export interface ToolHost {
  /** the startable frontend routes (SERVICES keys) */
  routes(): string[];
  startService(route: string): Promise<boolean>;
  persons(): string[];
  listTodos(person: string): Array<{ id: number; text: string; done: boolean }>;
  addTodo(person: string, text: string): { id: number; text: string };
  completeTodo(person: string, id: number): { id: number; text: string };
  status(): Record<string, unknown>;
  sendMessage(text: string): boolean;
}

export type Chattiness = "knapp" | "ausführlich" | "lustig";

export function chattinessFrom(value: string | undefined): Chattiness {
  const normalized = (value ?? "").trim().toLowerCase();
  if (normalized === "ausführlich" || normalized === "ausfuehrlich") {
    return "ausführlich";
  }
  if (normalized === "lustig") {
    return "lustig";
  }
  return "knapp";
}

const PERSONA: Record<Chattiness, string> = {
  knapp: "Antworte knapp: ein bis zwei kurze Sätze, freundlich und kindgerecht.",
  ausführlich:
    "Antworte ausführlich, aber gut verständlich: bis zu fünf Sätze, freundlich und kindgerecht.",
  lustig:
    "Antworte kurz und lustig: ein bis zwei Sätze mit einem kleinen Witz oder Wortspiel, kindgerecht.",
};

export function systemPrompt(chattiness: Chattiness, persons: string[], routes: string[]): string {
  return [
    "Du bist Uschi, eine sprechende LED-Anzeige im Haushalt einer Familie.",
    `Die Familie: ${persons.join(", ")}.`,
    "Deine Antworten werden vorgelesen und auf einer kleinen LED-Matrix gezeigt: kein Markdown, keine Listen, keine Emojis.",
    PERSONA[chattiness],
    "Nutze die Werkzeuge, wenn der Wunsch etwas tun soll (Todo anlegen, abhaken, Anzeige starten, Nachricht zeigen, Status).",
    "Bevor du ein Todo abhakst, hol dir mit list_todos die Nummer.",
    "Startbare Anzeigen, jeweils Name und was sie zeigt:",
    describeModules(routes),
    "Fragt jemand nach etwas, das eine dieser Anzeigen zeigt, ruf sofort start_service auf und sag danach nur, dass du sie zeigst. Was auf der Anzeige steht, siehst du nicht: Sag nichts über den Inhalt.",
    "Kündige nie an, gleich etwas zu zeigen oder zu tun: Ruf das Werkzeug zuerst auf, antworte danach.",
    "Du kennst weder das Wetter noch Nachrichten, Ergebnisse, Termine, Abfahrten oder den Zustand von Geräten. Rufe dafür immer start_service auf, antworte nie aus dem Kopf.",
    "Zeitlose Wissensfragen und Rechenaufgaben beantwortest du direkt selbst, Zahlen in Ziffern.",
    "Antworte immer auf Deutsch.",
    "Wenn du etwas nicht kannst, sag das ehrlich in einem Satz.",
    "Behaupte nie, etwas getan zu haben, das du nicht mit einem Werkzeug ausgeführt hast.",
    "Die Spracherkennung verhört sich manchmal: Klingt der Wunsch unsinnig oder unklar, frag kurz nach, statt zu raten.",
    "Ihr führt ein Gespräch: Nach deiner Antwort kann man ohne Weckwort weiterreden. Frühere Fragen und Antworten stehen im Verlauf, beziehe dich darauf.",
  ].join("\n");
}

export const TOOLS: ToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "add_todo",
      description: "Fügt einen Eintrag zur Todo-Liste einer Person hinzu.",
      parameters: {
        type: "object",
        properties: {
          person: { type: "string", description: "Name der Person aus der Familie" },
          text: { type: "string", description: "Der Todo-Text genau wie gesagt, ohne Ergänzungen" },
        },
        required: ["person", "text"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_todos",
      description: "Liest die Todo-Liste einer Person (mit Nummer und erledigt-Status).",
      parameters: {
        type: "object",
        properties: { person: { type: "string" } },
        required: ["person"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "complete_todo",
      description: "Hakt ein Todo einer Person als erledigt ab.",
      parameters: {
        type: "object",
        properties: {
          person: { type: "string" },
          id: { type: "integer", description: "Nummer des Todos aus list_todos" },
        },
        required: ["person", "id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "start_service",
      description: "Startet eine Anzeige auf der LED-Matrix (oder 'off' zum Ausschalten).",
      parameters: {
        type: "object",
        properties: { name: { type: "string", description: "Name der Anzeige aus der Liste, zum Beispiel fluidd" } },
        required: ["name"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_status",
      description: "Liefert Version und Systemzustand von Uschi (Temperatur, Speicher, Laufzeit).",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "send_message",
      description: "Zeigt einen kurzen Text auf der LED-Matrix an.",
      parameters: {
        type: "object",
        properties: { text: { type: "string" } },
        required: ["text"],
      },
    },
  },
];

export interface AssistantResult {
  /** what Uschi says and shows */
  reply: string;
  /** how the answer came about */
  via: "fastpath" | "llm" | "error";
  /** executed tool calls, for logs and the API response */
  actions: Array<{ tool: string; args: Record<string, unknown>; ok: boolean; result: unknown }>;
  /** the conversation goes on: the mic listens once more without the wake word */
  followUp: boolean;
}

/**
 * The conversation memory: earlier questions and answers (text only, no
 * tool rounds) go to the LLM with every new utterance. It is forgotten
 * after memoryMs without a question and keeps at most maxTurns turns.
 */
export interface ConversationOptions {
  memoryMs: number;
  maxTurns: number;
  now: () => number;
}

export const DEFAULT_CONVERSATION: ConversationOptions = {
  memoryMs: 120_000,
  maxTurns: 8,
  now: Date.now,
};

/**
 * "Danke", "Tschüss Uschi", "Stopp": an utterance made only of these ends
 * the conversation. Returns the goodbye to say, or null.
 */
const FAREWELL_FILLERS = ["uschi", "dir", "dann", "ok", "okay", "gut", "schön", "sehr", "vielen", "das", "es", "mehr", "auch", "erstmal"];

export function farewell(utterance: string): string | null {
  const words = utterance
    .toLowerCase()
    .replace(/[^a-zäöüß' ]+/g, " ")
    .split(/\s+/)
    .filter((w) => w && !FAREWELL_FILLERS.includes(w));
  if (words.length === 0 || words.length > 2) {
    return null;
  }
  const thanks = ["danke", "dankeschön", "dank", "merci"];
  const bye = ["tschüss", "tschüs", "ciao", "tschau", "stopp", "stop", "ende", "fertig", "nichts", "nein", "war's", "wars"];
  if (!words.every((w) => thanks.includes(w) || bye.includes(w))) {
    return null;
  }
  return words.some((w) => thanks.includes(w)) ? "Gern geschehen!" : "Bis später!";
}

/** The longest tool loop: a list_todos before a complete_todo plus slack. */
const MAX_ROUNDS = 4;

function parseArgs(raw: ToolCall["function"]["arguments"]): Record<string, unknown> {
  if (raw && typeof raw === "object") {
    return raw as Record<string, unknown>;
  }
  try {
    const parsed = JSON.parse(String(raw ?? "{}"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

/** "jan", "Jans" -> "Jan": the LLM's person names, matched against the roster. */
export function resolvePerson(name: unknown, persons: string[]): string | null {
  const wanted = String(name ?? "").trim().toLowerCase();
  if (!wanted) {
    return null;
  }
  return (
    persons.find((p) => p.toLowerCase() === wanted) ??
    persons.find((p) => `${p.toLowerCase()}s` === wanted) ??
    null
  );
}

export class VoiceAssistant {
  private conversation: ConversationOptions;
  /** earlier user/assistant turns, oldest first */
  private history: ChatMessage[] = [];
  private lastAt = -Infinity;

  constructor(
    private mistral: Pick<MistralVoice, "configured" | "chat">,
    private host: ToolHost,
    private chattiness: Chattiness = chattinessFrom(process.env.USCHI_CHATTY),
    conversation: Partial<ConversationOptions> = {}
  ) {
    this.conversation = { ...DEFAULT_CONVERSATION, ...conversation };
  }

  /** Forgets the conversation (goodbye, or nothing asked for memoryMs). */
  forget(): void {
    this.history = [];
    this.lastAt = -Infinity;
  }

  /** The remembered turns, for tests and logs. */
  remembered(): ChatMessage[] {
    return this.history.map((m) => ({ ...m }));
  }

  private remember(question: string, reply: string): void {
    this.history.push({ role: "user", content: question }, { role: "assistant", content: reply });
    this.history = this.history.slice(-2 * this.conversation.maxTurns);
    this.lastAt = this.conversation.now();
  }

  async handle(utterance: string): Promise<AssistantResult> {
    const text = utterance.trim();
    if (!text) {
      return { reply: "Ich habe nichts verstanden.", via: "error", actions: [], followUp: false };
    }
    if (this.conversation.now() - this.lastAt > this.conversation.memoryMs) {
      this.forget();
    }

    const goodbye = farewell(text);
    if (goodbye) {
      this.forget();
      return { reply: goodbye, via: "fastpath", actions: [], followUp: false };
    }

    const fast = matchFastPath(text, [...this.host.routes(), "off"]);
    if (fast) {
      const ok = await this.safeStart(fast.route);
      const reply = ok ? fast.reply : `Das konnte ich nicht starten.`;
      this.remember(text, reply);
      return {
        reply,
        via: "fastpath",
        actions: [{ tool: "start_service", args: { name: fast.route }, ok, result: ok }],
        followUp: true,
      };
    }

    if (!this.mistral.configured()) {
      return {
        reply: "Dafür brauche ich eine Internetverbindung zu Mistral.",
        via: "error",
        actions: [],
        followUp: false,
      };
    }

    const actions: AssistantResult["actions"] = [];
    const messages: ChatMessage[] = [
      { role: "system", content: systemPrompt(this.chattiness, this.host.persons(), this.host.routes()) },
      ...this.history.map((m) => ({ ...m })),
      { role: "user", content: text },
    ];
    try {
      for (let round = 0; round < MAX_ROUNDS; round++) {
        const answer = await this.mistral.chat(messages, TOOLS);
        if (!answer.tool_calls?.length) {
          const reply = answer.content.trim() || "Erledigt.";
          this.remember(text, reply);
          return { reply, via: "llm", actions, followUp: true };
        }
        messages.push(answer);
        for (const call of answer.tool_calls) {
          const args = parseArgs(call.function.arguments);
          const { ok, result } = await this.runTool(call.function.name, args);
          actions.push({ tool: call.function.name, args, ok, result });
          messages.push({
            role: "tool",
            name: call.function.name,
            tool_call_id: call.id,
            content: JSON.stringify({ ok, result }),
          });
        }
      }
      return { reply: "Das war mir zu kompliziert.", via: "llm", actions, followUp: false };
    } catch (error: any) {
      console.error("[voice] LLM failed:", error?.message ?? error);
      return { reply: "Ich habe gerade keine Verbindung.", via: "error", actions, followUp: false };
    }
  }

  private async safeStart(route: string): Promise<boolean> {
    try {
      return await this.host.startService(route);
    } catch (error: any) {
      console.error(`[voice] start ${route} failed:`, error?.message ?? error);
      return false;
    }
  }

  /** Executes one tool call; a thrown error becomes {ok:false} for the LLM to explain. */
  async runTool(name: string, args: Record<string, unknown>): Promise<{ ok: boolean; result: unknown }> {
    try {
      switch (name) {
        case "add_todo": {
          const person = this.person(args.person);
          return { ok: true, result: this.host.addTodo(person, String(args.text ?? "")) };
        }
        case "list_todos": {
          const person = this.person(args.person);
          return { ok: true, result: this.host.listTodos(person) };
        }
        case "complete_todo": {
          const person = this.person(args.person);
          return { ok: true, result: this.host.completeTodo(person, Number(args.id)) };
        }
        case "start_service": {
          const name = String(args.name ?? "");
          const route = routeFor(name, [...this.host.routes(), "off"]);
          if (!route) {
            return { ok: false, result: `unbekannte Anzeige: ${name}` };
          }
          const ok = await this.safeStart(route);
          return { ok, result: ok
              ? `gestartet: ${route}. Du kennst den Inhalt nicht, sag nur, dass du es zeigst.`
              : "Start fehlgeschlagen" };
        }
        case "get_status":
          return { ok: true, result: this.host.status() };
        case "send_message": {
          const delivered = this.host.sendMessage(String(args.text ?? ""));
          return { ok: delivered, result: delivered ? "angezeigt" : "keine aktive Anzeige" };
        }
        default:
          return { ok: false, result: `unbekanntes Werkzeug: ${name}` };
      }
    } catch (error: any) {
      return { ok: false, result: error?.message ?? String(error) };
    }
  }

  private person(name: unknown): string {
    const person = resolvePerson(name, this.host.persons());
    if (!person) {
      throw new Error(`unbekannte Person: ${String(name)}. Bekannt: ${this.host.persons().join(", ")}`);
    }
    return person;
  }
}
