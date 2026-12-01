import axios from "axios";

/**
 * MistralClient: the single seam to the Mistral chat API. Hides endpoint,
 * auth, model default and response shape behind one chat function; the
 * caller guards failures (a display child must never die on an API error,
 * ADR-0001 / #17). Future LLM consumers (word of the day, joke of the day)
 * dock here; hoisting this into its own package stays a cheap move later
 * precisely because the interface is one function.
 */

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

  constructor(options?: Partial<{ apiKey: string; model: string; transport: ChatTransport }>) {
    this.apiKey = options?.apiKey ?? process.env.MISTRAL_API_KEY ?? "";
    this.model = options?.model ?? process.env.MISTRAL_MODEL ?? DEFAULT_MODEL;
    this.transport = options?.transport ?? defaultTransport;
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
    const content = response?.data?.choices?.[0]?.message?.content;
    if (typeof content !== "string") {
      throw new Error("Mistral reply has no message content");
    }
    return content;
  }
}
