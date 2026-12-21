import { spawn, ChildProcess } from "child_process";
import * as readline from "readline";
import { UtteranceRecorder, VadOptions, SAMPLE_RATE, DEFAULT_VAD, rms } from "./recording.js";
import { DEFAULT_SENSITIVITY, wakeLevelFor } from "./voice-settings.js";

/**
 * MicLoop (#2): the body of `uschi-cli voice`. It owns the USB mic:
 *
 * - with a wake-word model (USCHI_WAKEWORD_MODEL) arecord runs
 *   continuously and feeds the openWakeWord helper (Uschi/voice/wakeword.py);
 *   a detection starts one recording,
 * - without one, arecord only runs on demand: SIGUSR1 (sent by the host
 *   for POST /api/listen) records one utterance.
 *
 * A recording ends by VAD (1.5 s silence, max 10 s) and goes to the
 * webserver as POST /api/voice?wait=1 - the host does STT, routing,
 * banner and speech, and answers after the reply has played, so Uschi
 * never hears (and wakes on) her own voice. Every failure is logged and
 * shown on the matrix; the loop itself never exits on purpose.
 *
 * Conversation: when the answer says followUp, the loop listens once more
 * without the wake word ("Noch was?", the chime, followUpMs to start
 * talking). Silence or a goodbye ("Danke", "Tschüss") ends it.
 */

export interface WakewordConfig {
  python: string;
  script: string;
  model: string;
  threshold: number;
  /** how loud the wake word must be (RMS) at the default sensitivity; default: twice the speech threshold */
  minLevel?: number;
}

export interface MicLoopOptions {
  device: string | null;
  wakeword: WakewordConfig | null;
  vad?: Partial<VadOptions>;
  /** 1-10, asked on every wake word (see voice-settings.ts) */
  sensitivity?: () => number;
  /** POST to the local webserver; resolves with its JSON answer (or anything, when there is none) */
  post(path: string, body: Buffer | object, contentType?: string): Promise<unknown>;
  /** is Uschi talking? Then a wake word is her own voice (answers to the apps, /api/say) */
  speaking?: () => Promise<boolean>;
  spawn?: (command: string, args: string[]) => ChildProcess;
  /** after an utterance, wake words are ignored this long */
  cooldownMs?: number;
  /** after an answer: how long a reply may take to start without the wake word; 0 = no conversation */
  followUpMs?: number;
}

/** the conversation window after an answer (USCHI_FOLLOWUP_MS) */
export const DEFAULT_FOLLOWUP_MS = 6000;

/** "Hey Uschi" heard, or Uschi asks for more after an answer */
type Trigger = "wake" | "follow-up";

/** how far back a wake word may lie: the phrase itself plus the helper's lag */
const WAKE_LEVEL_WINDOW_BYTES = 2.5 * SAMPLE_RATE * 2;

/** this much unread audio (3 s) means the wake-word helper hangs or lags */
const WAKE_MAX_BACKLOG_BYTES = 3 * SAMPLE_RATE * 2;

/** how often the wake-word state is repeated to the webserver (see ears.ts) */
const EARS_REPORT_MS = 10_000;

/** the chime after a wake word: what still rings in the mic, and how long to wait at most */
const CHIME_TAIL_MS = 200;
const CHIME_MAX_MS = 1500;

/** how often the live level goes to the banner's bar while recording */
const LEVEL_REPORT_MS = 100;

/**
 * Maps a chunk's RMS to the bar (0..1) on a log scale: a quarter of the
 * speech threshold is empty, the threshold itself half, four times it full.
 */
export function meterLevel(level: number, threshold: number): number {
  if (level <= 0 || threshold <= 0) {
    return 0;
  }
  const value = 0.5 + Math.log(level / threshold) / Math.log(16);
  return Math.min(Math.max(value, 0), 1);
}

type Mode = "idle" | "recording" | "busy";

export class MicLoop {
  private capture: ChildProcess | null = null;
  private wake: ChildProcess | null = null;
  private recorder: UtteranceRecorder | null = null;
  private mode: Mode = "idle";
  private quietUntil = 0;
  /** levels of the last 2.5 s fed to the wake-word helper */
  private levels: Array<{ bytes: number; level: number }> = [];
  private spawner: (command: string, args: string[]) => ChildProcess;
  private stopped = false;
  /** the wake-word model is loaded */
  private wakeReady = false;
  /** arecord delivers audio */
  private hearing = false;
  /** the helper does not keep up: audio is dropped until it does */
  private lagging = false;
  private earsReported = false;
  private earsTimer: NodeJS.Timeout | null = null;
  /** loudest chunk since the last level report, and when that was */
  private meterPeak = 0;
  private meterAt = 0;

  constructor(private options: MicLoopOptions) {
    this.spawner =
      options.spawn ?? ((command, args) => spawn(command, args, { stdio: ["pipe", "pipe", "pipe"] }));
  }

  start(): void {
    if (!this.options.device) {
      console.error("[voice] no USB sound card found - set USCHI_MIC_DEVICE or plug one in");
      void this.banner("Kein Mikrofon gefunden", "error");
      return;
    }
    if (this.options.wakeword) {
      this.startWakeword(this.options.wakeword);
      this.startCapture();
      this.earsTimer = setInterval(() => this.reportEars(), EARS_REPORT_MS);
    } else {
      console.log("[voice] no USCHI_WAKEWORD_MODEL: listening only on request (POST /api/listen)");
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.earsTimer) {
      clearInterval(this.earsTimer);
    }
    this.capture?.kill("SIGTERM");
    this.wake?.kill("SIGTERM");
  }

  /** One utterance now (wake word or push-to-talk). Ignored while one runs. */
  listen(trigger: Trigger = "wake"): boolean {
    if (this.mode !== "idle" || !this.options.device) {
      return false;
    }
    this.mode = "recording";
    const followUpMs = this.options.followUpMs ?? DEFAULT_FOLLOWUP_MS;
    this.recorder = new UtteranceRecorder(
      trigger === "follow-up" ? { ...this.options.vad, noSpeechMs: followUpMs } : this.options.vad
    );
    this.levels = [];
    this.meterPeak = 0;
    this.meterAt = 0;
    void this.banner(trigger === "follow-up" ? "Noch was?" : "Ich höre zu …", "listening");
    if (!this.capture) {
      this.startCapture();
    }
    return true;
  }

  /** Feeds one PCM chunk: to the recording when one runs, else to the wake-word helper. */
  onChunk(chunk: Buffer): void {
    this.hearing = true;
    this.earsChanged();
    if (this.recorder) {
      const state = this.recorder.feed(chunk);
      if (state !== "listening") {
        void this.finish(state);
      } else {
        this.reportLevel(chunk);
      }
      return;
    }
    this.levels.push({ bytes: chunk.length, level: rms(chunk) });
    let bytes = this.levels.reduce((sum, l) => sum + l.bytes, 0);
    while (this.levels.length > 1 && bytes - this.levels[0].bytes >= WAKE_LEVEL_WINDOW_BYTES) {
      bytes -= this.levels.shift()!.bytes;
    }
    if (this.wake?.stdin?.writable) {
      this.lagging = this.wake.stdin.writableLength > WAKE_MAX_BACKLOG_BYTES;
      if (!this.lagging) {
        this.wake.stdin.write(chunk);
      }
      this.earsChanged();
    }
  }

  onWake(line: string): void {
    if (Date.now() < this.quietUntil) {
      return;
    }
    // the model often fires on room noise and faint sounds: a wake word
    // only counts when something clearly louder than that was heard
    const level = Math.round(Math.max(0, ...this.levels.map((l) => l.level)));
    const base =
      this.options.wakeword?.minLevel ?? 2 * (this.options.vad?.threshold ?? DEFAULT_VAD.threshold);
    const minLevel = wakeLevelFor(this.options.sensitivity?.() ?? DEFAULT_SENSITIVITY, base);
    if (level < minLevel) {
      console.log(`[voice] ignored, too quiet: ${line} (level ${level} < ${minLevel})`);
      return;
    }
    if (this.options.speaking) {
      void this.wakeUnlessSpeaking(this.options.speaking, line, level);
    } else {
      this.wakeUp(line, level);
    }
  }

  private async wakeUnlessSpeaking(
    speaking: () => Promise<boolean>,
    line: string,
    level: number
  ): Promise<void> {
    // a webserver that does not answer must not make her deaf
    if (await speaking().catch(() => false)) {
      console.log(`[voice] ignored, Uschi is speaking: ${line} (level ${level})`);
    } else if (!this.stopped) {
      this.wakeUp(line, level);
    }
  }

  private wakeUp(line: string, level: number): void {
    console.log(`[voice] wake word: ${line} (level ${level})`);
    if (this.listen() && this.recorder) {
      void this.chime(this.recorder);
    }
  }

  /**
   * The chime plays while the recording already runs, so a command spoken
   * right after "Hey Uschi" is complete; only the silence detection waits.
   */
  private async chime(recorder: UtteranceRecorder): Promise<void> {
    recorder.paused = true;
    const limit = setTimeout(() => (recorder.paused = false), CHIME_MAX_MS);
    await this.options.post("/api/voice/chime", {}).catch(() => {});
    setTimeout(() => {
      clearTimeout(limit);
      recorder.paused = false;
    }, CHIME_TAIL_MS);
  }

  private async finish(state: "done" | "no-speech"): Promise<void> {
    const wav = this.recorder?.wav();
    console.log(`[voice] recording ${state}, loudest level ${Math.round(this.recorder?.peak ?? 0)}`);
    this.recorder = null;
    if (!this.options.wakeword) {
      this.stopCapture(); // on-demand mode: free the mic again
    }
    // the recording is over: "Ich höre zu" and its bar go away at once,
    // the transcript banner follows when STT has answered
    void this.banner("", "clear");
    if (state === "no-speech" || !wav) {
      console.log("[voice] nobody spoke, back to idle");
      this.mode = "idle";
      return;
    }
    this.mode = "busy";
    let followUp = false;
    try {
      const answer = await this.options.post("/api/voice?wait=1", wav, "audio/wav");
      followUp = (answer as { followUp?: unknown } | null)?.followUp === true;
    } catch (error: any) {
      console.error("[voice] could not hand the utterance to the webserver:", error?.message ?? error);
    } finally {
      this.quietUntil = Date.now() + (this.options.cooldownMs ?? 1500);
      this.mode = "idle";
    }
    if (followUp && !this.stopped && (this.options.followUpMs ?? DEFAULT_FOLLOWUP_MS) > 0) {
      console.log("[voice] conversation: listening for a reply");
      if (this.listen("follow-up") && this.recorder) {
        void this.chime(this.recorder);
      }
    }
  }

  private startCapture(): void {
    const device = this.options.device as string;
    const capture = this.spawner("arecord", [
      "-q",
      "-D",
      device,
      "-t",
      "raw",
      "-f",
      "S16_LE",
      "-r",
      String(SAMPLE_RATE),
      "-c",
      "1",
    ]);
    this.capture = capture;
    let stderr = "";
    capture.stderr?.on("data", (data) => (stderr += String(data)));
    capture.stdout?.on("data", (chunk: Buffer) => this.onChunk(chunk));
    capture.on("error", (error) => console.error("[voice] arecord failed to start:", error.message));
    capture.on("exit", (code) => {
      // stopCapture() clears this.capture before the kill: arecord then
      // exits 1 ("interrupted system call"), which is no mic failure
      const intentional = this.capture !== capture;
      if (!intentional) {
        this.capture = null;
        this.hearing = false;
        this.earsChanged();
      }
      if (this.stopped || intentional || code === null || code === 0) {
        return;
      }
      console.error(`[voice] arecord exited ${code}: ${stderr.trim()}`);
      void this.banner("Kein Mikrofon", "error");
      if (this.recorder) {
        this.recorder = null;
        this.mode = "idle";
      }
      if (this.options.wakeword) {
        setTimeout(() => !this.stopped && !this.capture && this.startCapture(), 10_000);
      }
    });
  }

  private stopCapture(): void {
    const capture = this.capture;
    this.capture = null;
    capture?.kill("SIGTERM");
  }

  private startWakeword(config: WakewordConfig): void {
    const wake = this.spawner(config.python, [
      config.script,
      "--model",
      config.model,
      "--threshold",
      String(config.threshold),
    ]);
    this.wake = wake;
    wake.stdin?.on("error", () => {}); // EPIPE when the helper dies: the exit handler reports
    wake.stderr?.on("data", (data) => console.error(`[voice] wakeword: ${String(data).trim()}`));
    if (wake.stdout) {
      readline.createInterface({ input: wake.stdout }).on("line", (line) => {
        if (line.startsWith("wake")) {
          this.onWake(line);
        } else if (line.trim()) {
          if (line.startsWith("ready")) {
            this.wakeReady = true;
            this.earsChanged();
          }
          console.log(`[voice] wakeword: ${line}`);
        }
      });
    }
    wake.on("error", (error) => console.error("[voice] wake-word helper failed to start:", error.message));
    wake.on("exit", (code) => {
      if (this.wake === wake) {
        this.wake = null;
        this.wakeReady = false;
        this.earsChanged();
      }
      if (this.stopped) {
        return;
      }
      console.error(`[voice] wake-word helper exited (${code}), restart in 30 s`);
      setTimeout(() => !this.stopped && !this.wake && this.startWakeword(config), 30_000);
    });
  }

  /** The bar under "Ich höre zu": the loudest chunk, at most every LEVEL_REPORT_MS. */
  private reportLevel(chunk: Buffer): void {
    this.meterPeak = Math.max(this.meterPeak, rms(chunk));
    const now = Date.now();
    if (now - this.meterAt < LEVEL_REPORT_MS) {
      return;
    }
    const threshold = this.options.vad?.threshold ?? DEFAULT_VAD.threshold;
    const level = meterLevel(this.meterPeak, threshold);
    this.meterPeak = 0;
    this.meterAt = now;
    // cosmetic: a lost level is replaced by the next one
    this.options.post("/api/voice/level", { level }).catch(() => {});
  }

    private earsOpen(): boolean {
    return this.wakeReady && this.hearing && !this.lagging;
  }

  /** Tells the webserver whether "Hey Uschi" works right now (the header dot). */
  private earsChanged(): void {
    if (this.options.wakeword && this.earsOpen() !== this.earsReported) {
      this.reportEars();
    }
  }

  private reportEars(): void {
    if (this.stopped) {
      return;
    }
    this.earsReported = this.earsOpen();
    // a lost report is repeated by the timer
    this.options.post("/api/voice/ears", { listening: this.earsReported }).catch(() => {});
  }

  private async banner(text: string, kind: "listening" | "error" | "clear"): Promise<void> {
    try {
      await this.options.post("/api/voice/banner", { text, kind });
    } catch {
      // the webserver may be restarting: the banner is cosmetic
    }
  }
}
