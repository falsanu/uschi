import axios from "axios";
import * as fs from "fs";
import * as path from "path";

/**
 * MistralClient: the single seam to the Mistral chat API. Hides endpoint,
 * auth, model default and response shape behind one chat function; the
 * caller guards failures (a display child must never die on an API error,
 * ADR-0001 / #17). Future LLM consumers (word of the day, joke of the day)
 * dock here; hoisting this into its own package stays a cheap move later
 * precisely because the interface is one function.
 *
 * Token counting (issue #47): Mistral has no endpoint to query a key's
 * consumption, so the only reliable source is counting at this seam. Every
 * chat() adds the response's usage block to a ledger in data/; counting is
 * fully guarded - it must never endanger the chat (ADR-0001).
 */

/** One day's token usage, split the way Mistral reports it. */
export interface MistralTokenDay {
  prompt: number;
  completion: number;
  total: number;
}

/**
 * The persisted ledger: the lifetime total plus one entry per day. Written
 * by MistralClient.chat(), read by the status module and /api/status.
 */
export interface MistralTokenLedger {
  total: number;
  byDay: Record<string, MistralTokenDay>;
}

/**
 * The deploy-excluded counter file at the repo/install root (the tasks.json
 * pattern): from display/dist (or display/src in tests) up 2 = root, data/
 * is never overwritten by a deploy.
 */
export const MISTRAL_TOKENS_FILE = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "data",
  "mistral-tokens.json"
);

/** "YYYY-MM-DD" of a moment in the host's local time - the day a user means. */
export function tokenDayKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function finiteNonNegative(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/**
 * The ledger from disk; null when the file is missing or broken (ENOENT,
 * bad JSON, wrong shape) - callers start at 0 instead of throwing. A single
 * broken day is skipped, it must not zero the rest of the ledger.
 */
export function readTokenLedger(file: string): MistralTokenLedger | null {
  try {
    const data: any = JSON.parse(fs.readFileSync(file, "utf8"));
    if (
      !data ||
      typeof data !== "object" ||
      typeof data.total !== "number" ||
      !data.byDay ||
      typeof data.byDay !== "object"
    ) {
      return null; // not a ledger: wrong shape counts as broken
    }
    const byDay: Record<string, MistralTokenDay> = {};
    for (const [key, day] of Object.entries(data.byDay ?? {})) {
      const entry = day as any;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !entry || typeof entry !== "object") {
        continue;
      }
      byDay[key] = {
        prompt: finiteNonNegative(entry.prompt),
        completion: finiteNonNegative(entry.completion),
        total: finiteNonNegative(entry.total),
      };
    }
    return { total: finiteNonNegative(data.total), byDay };
  } catch {
    return null; // no ledger yet or unreadable: counting starts at 0
  }
}

/** write-then-rename like the tasks store: readers never see a half file. */
function writeTokenLedger(file: string, ledger: MistralTokenLedger): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(ledger, null, 2) + "\n");
  fs.renameSync(tmp, file);
}

const CHAT_URL = "https://api.mistral.ai/v1/chat/completions";
const DEFAULT_MODEL = "mistral-small-latest";

export interface ChatOptions {
  /** role instruction: tone and output contract */
  system: string;
  /** the actual request content */
  user: string;
  /** 0 by default: uschi's LLM calls want deterministic output */
  temperature?: number;
}

/** Injectable transport so tests never touch the network. */
export type ChatTransport = (
  url: string,
  body: unknown,
  headers: Record<string, string>
) => Promise<{ data: any }>;

async function defaultTransport(
  url: string,
  body: unknown,
  headers: Record<string, string>
): Promise<{ data: any }> {
  return axios.post(url, body, { headers });
}

export class MistralClient {
  private apiKey: string;
  private model: string;
  private transport: ChatTransport;
  private tokenFile: string;
  private now: () => Date;

  constructor(
    options?: Partial<{
      apiKey: string;
      model: string;
      transport: ChatTransport;
      tokenFile: string;
      now: () => Date;
    }>
  ) {
    this.apiKey = options?.apiKey ?? process.env.MISTRAL_API_KEY ?? "";
    this.model = options?.model ?? process.env.MISTRAL_MODEL ?? DEFAULT_MODEL;
    this.transport = options?.transport ?? defaultTransport;
    this.tokenFile = options?.tokenFile ?? MISTRAL_TOKENS_FILE;
    this.now = options?.now ?? (() => new Date());
  }

  /** False when no key is configured; callers fall back gracefully. */
  configured(): boolean {
    return this.apiKey.length > 0;
  }

  /** The content of the model's reply; throws with the status on API errors. */
  async chat(options: ChatOptions): Promise<string> {
    const response = await this.transport(
      CHAT_URL,
      {
        model: this.model,
        temperature: options.temperature ?? 0,
        messages: [
          { role: "system", content: options.system },
          { role: "user", content: options.user },
        ],
      },
      {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      }
    );
    // count before the content check: the API call happened, the tokens
    // are spent even when the reply turns out malformed
    this.countTokens(response?.data?.usage);
    const content = response?.data?.choices?.[0]?.message?.content;
    if (typeof content !== "string") {
      throw new Error("Mistral reply has no message content");
    }
    return content;
  }

  /**
   * Adds one response's usage block to the ledger. Never throws (ADR-0001):
   * a missing block, a broken file (starts at 0) or a failing write is
   * logged and swallowed - counting must never endanger the chat.
   */
  private countTokens(usage: any): void {
    try {
      const prompt = finiteNonNegative(usage?.prompt_tokens);
      const completion = finiteNonNegative(usage?.completion_tokens);
      const rawTotal = Number(usage?.total_tokens);
      const total = Number.isFinite(rawTotal) && rawTotal >= 0 ? rawTotal : prompt + completion;
      if (!prompt && !completion && !total) {
        return; // no usage block: nothing to count
      }
      const ledger = readTokenLedger(this.tokenFile) ?? { total: 0, byDay: {} };
      const key = tokenDayKey(this.now());
      const day = ledger.byDay[key] ?? { prompt: 0, completion: 0, total: 0 };
      day.prompt += prompt;
      day.completion += completion;
      day.total += total;
      ledger.byDay[key] = day;
      ledger.total += total;
      writeTokenLedger(this.tokenFile, ledger);
    } catch (error: any) {
      console.error("[Mistral] token counting failed:", error?.message ?? error);
    }
  }
}
