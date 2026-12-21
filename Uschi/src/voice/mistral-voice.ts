import * as fs from "fs";
import * as path from "path";

/**
 * MistralVoice: the one seam to Mistral's audio and tool-calling endpoints
 * for the voice loop (#2) - speech (TTS), transcriptions (STT) and chat
 * with tools. Same shape as the display's MistralClient
 * (display/src/mistral.ts): injectable transport, configured() guard,
 * callers guard every failure. One key for everything: MISTRAL_API_KEY.
 */

const BASE_URL = "https://api.mistral.ai/v1";
/** Voxtral TTS 3; MISTRAL_TTS_MODEL overrides. */
export const DEFAULT_TTS_MODEL = "voxtral-mini-tts-3-0";
/**
 * "Marie", French Voxtral 2 preset in its excited variant: speaks German
 * well and sounds cheerful (Jan's pick from the samples, 2026-12-21).
 * "Heidi" (voice_481) is the only German preset but has no cheerful variant.
 */
export const DEFAULT_TTS_VOICE = "fr_marie_excited";
/**
 * Optional inline Voxtral emotion tag ("[emotion=happy]") in front of every
 * sentence, for voices without emotion variants such as Heidi
 * (docs.mistral.ai, text-to-speech/emotion-tags, 2026-12-21). One tag per
 * sentence because a single tag before a long input can end the audio
 * early. Off by default: the default voice is already cheerful.
 */
export const DEFAULT_TTS_EMOTION = "";
export const DEFAULT_STT_MODEL = "voxtral-mini-latest";
export const DEFAULT_CHAT_MODEL = "mistral-small-latest";

/** A JSON body or a multipart form; returns the parsed JSON reply, throws on HTTP errors. */
export type VoiceTransport = (
  url: string,
  body: unknown,
  headers: Record<string, string>
) => Promise<any>;

async function fetchTransport(
  url: string,
  body: unknown,
  headers: Record<string, string>
): Promise<any> {
  const isForm = body instanceof FormData;
  const response = await fetch(url, {
    method: "POST",
    headers: isForm ? headers : { ...headers, "Content-Type": "application/json" },
    body: isForm ? (body as FormData) : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Mistral ${response.status}: ${text.slice(0, 200)}`);
  }
  return response.json();
}

/** One chat message in Mistral's format (tool calls included). */
export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  name?: string;
  tool_call_id?: string;
  tool_calls?: ToolCall[];
}

export interface ToolCall {
  id: string;
  type?: "function";
  function: { name: string; arguments: string | Record<string, unknown> };
}

export interface ToolDefinition {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

/** The token ledger the status module shows (same file and format as display/src/mistral.ts). */
export const MISTRAL_TOKENS_FILE = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "data",
  "mistral-tokens.json"
);

/**
 * Adds one usage block to the shared token ledger (#47). Never throws:
 * counting must never endanger the voice loop.
 */
export function countTokens(file: string, usage: any, now = new Date()): void {
  try {
    const total = Number(usage?.total_tokens);
    if (!Number.isFinite(total) || total <= 0) {
      return;
    }
    const prompt = Math.max(0, Number(usage?.prompt_tokens) || 0);
    const completion = Math.max(0, Number(usage?.completion_tokens) || 0);
    let ledger: any;
    try {
      ledger = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      ledger = null;
    }
    if (!ledger || typeof ledger.total !== "number" || typeof ledger.byDay !== "object") {
      ledger = { total: 0, byDay: {} };
    }
    const pad = (n: number) => String(n).padStart(2, "0");
    const key = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const day = ledger.byDay[key] ?? { prompt: 0, completion: 0, total: 0 };
    day.prompt += prompt;
    day.completion += completion;
    day.total += total;
    ledger.byDay[key] = day;
    ledger.total += total;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.voice.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(ledger, null, 2) + "\n");
    fs.renameSync(tmp, file);
  } catch (error: any) {
    console.error("[voice] token counting failed:", error?.message ?? error);
  }
}

function emotionFromEnv(value: string | undefined): string {
  const v = (value ?? "").trim().toLowerCase();
  if (v === "") {
    return DEFAULT_TTS_EMOTION;
  }
  return v === "off" || v === "none" ? "" : v;
}

/**
 * Puts "[emotion=<emotion>]" in front of every sentence. Text that already
 * carries its own emotion tag, or an empty emotion, stays as it is.
 */
export function withEmotion(text: string, emotion: string): string {
  if (!emotion || text.includes("[emotion=")) {
    return text;
  }
  const tag = `[emotion=${emotion}]`;
  return tag + text.trim().replace(/([.!?…])\s+(?=\S)/g, `$1 ${tag}`);
}

export interface MistralVoiceOptions {
  apiKey: string;
  ttsModel: string;
  ttsVoice: string;
  /** Voxtral emotion tag value, "" for none */
  ttsEmotion: string;
  sttModel: string;
  chatModel: string;
  transport: VoiceTransport;
  tokenFile: string | null;
  /** words the transcription should prefer (Mistral context_bias) */
  sttHints: string[];
}

export class MistralVoice {
  private options: MistralVoiceOptions;

  constructor(options: Partial<MistralVoiceOptions> = {}, env: NodeJS.ProcessEnv = process.env) {
    this.options = {
      apiKey: options.apiKey ?? env.MISTRAL_API_KEY ?? "",
      ttsModel: options.ttsModel ?? (env.MISTRAL_TTS_MODEL || DEFAULT_TTS_MODEL),
      ttsVoice: options.ttsVoice ?? (env.MISTRAL_TTS_VOICE || DEFAULT_TTS_VOICE),
      ttsEmotion: options.ttsEmotion ?? emotionFromEnv(env.MISTRAL_TTS_EMOTION),
      sttModel: options.sttModel ?? (env.MISTRAL_STT_MODEL || DEFAULT_STT_MODEL),
      chatModel: options.chatModel ?? (env.MISTRAL_MODEL || DEFAULT_CHAT_MODEL),
      transport: options.transport ?? fetchTransport,
      tokenFile: options.tokenFile === undefined ? MISTRAL_TOKENS_FILE : options.tokenFile,
      sttHints: options.sttHints ?? ["Uschi"],
    };
  }

  /** False without a key: the voice loop then says so on the matrix instead of calling out. */
  configured(): boolean {
    return this.options.apiKey.length > 0;
  }

  private auth(): Record<string, string> {
    return { Authorization: `Bearer ${this.options.apiKey}` };
  }

  /** Text to a WAV buffer (POST /v1/audio/speech answers JSON with base64 audio_data). */
  async speak(text: string): Promise<Buffer> {
    const reply = await this.options.transport(
      `${BASE_URL}/audio/speech`,
      {
        model: this.options.ttsModel,
        voice_id: this.options.ttsVoice,
        input: withEmotion(text, this.options.ttsEmotion),
        response_format: "wav",
      },
      this.auth()
    );
    const data = reply?.audio_data;
    if (typeof data !== "string" || data.length === 0) {
      throw new Error("Mistral speech reply has no audio_data");
    }
    return Buffer.from(data, "base64");
  }

  /** Audio bytes to text (POST /v1/audio/transcriptions, multipart). */
  async transcribe(audio: Buffer, filename: string, language = "de"): Promise<string> {
    const form = new FormData();
    form.append("model", this.options.sttModel);
    form.append("language", language);
    // the names STT must not mishear ("Oshin" instead of "Uschi", 2026-12-19)
    for (const term of this.options.sttHints) {
      form.append("context_bias", term);
    }
    form.append("file", new Blob([new Uint8Array(audio)]), filename);
    const reply = await this.options.transport(`${BASE_URL}/audio/transcriptions`, form, this.auth());
    this.count(reply?.usage);
    const text = reply?.text;
    if (typeof text !== "string") {
      throw new Error("Mistral transcription reply has no text");
    }
    return text.trim();
  }

  /** One chat round with tools; returns the assistant message (content and/or tool_calls). */
  async chat(messages: ChatMessage[], tools: ToolDefinition[]): Promise<ChatMessage> {
    const reply = await this.options.transport(
      `${BASE_URL}/chat/completions`,
      {
        model: this.options.chatModel,
        temperature: 0.3,
        messages,
        tools,
        tool_choice: "auto",
      },
      this.auth()
    );
    this.count(reply?.usage);
    const message = reply?.choices?.[0]?.message;
    if (!message || typeof message !== "object") {
      throw new Error("Mistral chat reply has no message");
    }
    return {
      role: "assistant",
      content: typeof message.content === "string" ? message.content : "",
      tool_calls: Array.isArray(message.tool_calls) ? message.tool_calls : undefined,
    };
  }

  private count(usage: unknown): void {
    if (this.options.tokenFile) {
      countTokens(this.options.tokenFile, usage);
    }
  }
}
