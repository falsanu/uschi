import { VoiceAssistant, AssistantResult } from "./assistant.js";
import { MistralVoice } from "./mistral-voice.js";
import { Speaker } from "./speaker.js";

/**
 * VoiceService (#2): the webserver-side half of the voice loop. It owns
 * the one Speaker queue, so everything Uschi says - /api/say, answers to
 * /api/voice, answers to the Pi's own mic process - plays strictly one
 * after the other. Never throws to the route: failures turn into a matrix
 * line plus an error field in the JSON.
 */

/** Matrix banner lines: the transcript, then the answer. */
export interface BannerLine {
  text: string;
  /** 0xRRGGBB */
  color: number;
}

export const TRANSCRIPT_COLOR = 0x8fb8ff;
export const ANSWER_COLOR = 0xffffff;
export const ERROR_COLOR = 0xff6040;

export interface VoiceServiceDeps {
  mistral: Pick<MistralVoice, "configured" | "speak" | "transcribe">;
  assistant: Pick<VoiceAssistant, "handle">;
  speaker: Pick<Speaker, "enqueue" | "queued">;
  /** shows lines on the LED matrix for a few seconds; false when no display runs */
  showBanner(lines: BannerLine[]): boolean;
}

export interface SayResult {
  spoken: boolean;
  error?: string;
}

export interface VoiceResult extends Partial<AssistantResult> {
  transcript: string;
  spoken: boolean;
  error?: string;
}

/** File name for the STT upload: Mistral decides the format by the extension. */
export function filenameFor(mimeType: string | undefined): string {
  const type = (mimeType ?? "").split(";")[0].trim().toLowerCase();
  const ext: Record<string, string> = {
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/wave": "wav",
    "audio/webm": "webm",
    "video/webm": "webm",
    "audio/ogg": "ogg",
    "audio/mpeg": "mp3",
    "audio/mp3": "mp3",
    "audio/mp4": "m4a",
    "audio/x-m4a": "m4a",
    "audio/aac": "aac",
    "audio/flac": "flac",
  };
  return `voice.${ext[type] ?? "wav"}`;
}

export class VoiceService {
  constructor(private deps: VoiceServiceDeps) {}

  /**
   * Speaks one text (TTS + queue). Resolves once it is queued - or, with
   * wait, once it has played (the mic process must not hear Uschi talk).
   */
  async say(text: string, options: { wait?: boolean } = {}): Promise<SayResult> {
    const trimmed = text.trim();
    if (!trimmed) {
      return { spoken: false, error: "empty text" };
    }
    if (!this.deps.mistral.configured()) {
      return { spoken: false, error: "MISTRAL_API_KEY missing" };
    }
    try {
      const wav = await this.deps.mistral.speak(trimmed);
      const played = this.deps.speaker.enqueue(wav);
      if (options.wait) {
        return { spoken: await played };
      }
      return { spoken: true };
    } catch (error: any) {
      console.error("[voice] speech synthesis failed:", error?.message ?? error);
      return { spoken: false, error: "speech synthesis failed" };
    }
  }

  /** One recorded utterance: STT, router, banner, spoken answer. */
  async handleAudio(
    audio: Buffer,
    mimeType?: string,
    options: { wait?: boolean } = {}
  ): Promise<VoiceResult> {
    if (!audio.length) {
      return { transcript: "", spoken: false, error: "empty audio" };
    }
    if (!this.deps.mistral.configured()) {
      this.deps.showBanner([{ text: "Keine Verbindung zu Mistral", color: ERROR_COLOR }]);
      return { transcript: "", spoken: false, error: "MISTRAL_API_KEY missing" };
    }
    let transcript: string;
    try {
      transcript = await this.deps.mistral.transcribe(audio, filenameFor(mimeType));
    } catch (error: any) {
      console.error("[voice] transcription failed:", error?.message ?? error);
      this.deps.showBanner([{ text: "Keine Verbindung", color: ERROR_COLOR }]);
      return { transcript: "", spoken: false, error: "transcription failed" };
    }
    console.log(`[voice] heard: ${transcript}`);
    return this.handleText(transcript, options);
  }

  /** The text half: also the entry for typed commands. */
  async handleText(transcript: string, options: { wait?: boolean } = {}): Promise<VoiceResult> {
    if (!transcript.trim()) {
      this.deps.showBanner([{ text: "Ich habe nichts gehört.", color: ERROR_COLOR }]);
      return { transcript, spoken: false, error: "nothing heard" };
    }
    const result = await this.deps.assistant.handle(transcript);
    console.log(`[voice] answer (${result.via}): ${result.reply}`);
    this.deps.showBanner([
      { text: transcript, color: TRANSCRIPT_COLOR },
      { text: result.reply, color: result.via === "error" ? ERROR_COLOR : ANSWER_COLOR },
    ]);
    const said = await this.say(result.reply, options);
    return {
      transcript,
      ...result,
      // only an answer that was heard invites a reply without the wake word
      followUp: result.followUp && said.spoken,
      spoken: said.spoken,
      error: said.error,
    };
  }
}
