import { Command } from "@oclif/core";
import dotenv from "dotenv";
import path from "path";
import { captureDevice } from "../../voice/audio-device.js";
import { VoiceSettings, VOICE_SETTINGS_FILE } from "../../voice/voice-settings.js";
import { MicLoop, WakewordConfig } from "../../voice/mic-loop.js";

// same .env as the webserver (the host spawns this process from Uschi/)
dotenv.config({ path: path.resolve(process.cwd(), "..", ".env") });

/** The wake-word helper config, or null when no model is configured. */
export function wakewordFrom(env: NodeJS.ProcessEnv): WakewordConfig | null {
  const model = env.USCHI_WAKEWORD_MODEL?.trim();
  if (!model) {
    return null;
  }
  const threshold = Number(env.USCHI_WAKEWORD_THRESHOLD);
  const minLevel = Number(env.USCHI_WAKEWORD_MIN_LEVEL);
  return {
    python: env.USCHI_WAKEWORD_PYTHON?.trim() || "python3",
    // Uschi/dist/commands/voice -> Uschi/voice/wakeword.py
    script: path.resolve(import.meta.dirname, "..", "..", "..", "voice", "wakeword.py"),
    model,
    threshold: Number.isFinite(threshold) && threshold > 0 && threshold < 1 ? threshold : 0.5,
    ...(Number.isFinite(minLevel) && minLevel > 0 && { minLevel }),
  };
}

export default class Voice extends Command {
  static description =
    "Mic loop of the voice assistant (#2): wake word or push-to-talk, VAD recording, hands utterances to the webserver";

  async run(): Promise<void> {
    const base = `http://127.0.0.1:${process.env.PORT || 3000}`;
    const threshold = Number(process.env.USCHI_VAD_THRESHOLD);
    const followUpMs = Number(process.env.USCHI_FOLLOWUP_MS);
    const loop = new MicLoop({
      device: captureDevice(),
      wakeword: wakewordFrom(process.env),
      vad: Number.isFinite(threshold) && threshold > 0 ? { threshold } : {},
      ...(process.env.USCHI_FOLLOWUP_MS?.trim() && Number.isFinite(followUpMs) && followUpMs >= 0 && { followUpMs }),
      sensitivity: () => new VoiceSettings(VOICE_SETTINGS_FILE).sensitivity(),
      speaking: async () => {
        const response = await fetch(`${base}/api/voice`, { signal: AbortSignal.timeout(1000) });
        return ((await response.json()) as { speaking?: boolean }).speaking === true;
      },
      post: async (route, body, contentType) => {
        const isAudio = Buffer.isBuffer(body);
        const response = await fetch(`${base}${route}`, {
          method: "POST",
          headers: { "Content-Type": isAudio ? (contentType ?? "audio/wav") : "application/json" },
          body: isAudio ? new Uint8Array(body as Buffer) : JSON.stringify(body),
          signal: AbortSignal.timeout(120_000),
        });
        if (!response.ok) {
          throw new Error(`${route} answered ${response.status}`);
        }
        return response.json().catch(() => null);
      },
    });
    process.on("SIGUSR1", () => {
      if (!loop.listen()) {
        console.log("[voice] listen request ignored (busy or no mic)");
      }
    });
    const shutdown = () => {
      loop.stop();
      process.exit(0);
    };
    process.on("SIGTERM", shutdown);
    process.on("SIGINT", shutdown);
    loop.start();
    // keep the process alive in on-demand mode (no open handles otherwise)
    setInterval(() => {}, 1 << 30);
  }
}
