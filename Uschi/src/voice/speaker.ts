import { spawn } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

/**
 * Speaker: the FIFO queue in front of the sound card (#2). Two utterances
 * in quick succession play one after the other, never on top of each
 * other (one aplay at a time also keeps the USB card from answering
 * "device busy"). Every failure is logged and swallowed - a missing card
 * or a broken file must never take the webserver down (ADR-0001 / #14).
 */

/** Plays one WAV file to the end; rejects when the player fails. */
export type PlayFile = (file: string, device: string | null) => Promise<void>;

/** aplay on the given ALSA device (-q: no banner in journalctl). */
export const aplay: PlayFile = (file, device) =>
  new Promise((resolve, reject) => {
    const args = device ? ["-q", "-D", device, file] : ["-q", file];
    const child = spawn("aplay", args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr?.on("data", (chunk) => (stderr += String(chunk)));
    child.on("error", (error) => reject(error));
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`aplay exited ${code}: ${stderr.trim()}`))
    );
  });

/**
 * After playback the Pi's mic may still report a wake word from Uschi's
 * own voice: the helper lags, and the level window looks back 2.5 s.
 */
export const ECHO_MS = 3000;

/** breath between the chime and the answer */
const CHIME_PAUSE_MS = 250;

export interface SpeakerOptions {
  /** the ALSA device, re-resolved per utterance (USB card plugged in later) */
  device: () => string | null;
  play?: PlayFile;
  tmpDir?: string;
  /** a short WAV played before every utterance, skipped while it does not exist */
  chime?: string;
  now?: () => number;
}

export class Speaker {
  private queue: Promise<void> = Promise.resolve();
  private pending = 0;
  private counter = 0;
  private silentSince = -Infinity;
  private now: () => number;
  private play: PlayFile;
  private tmpDir: string;

  constructor(private options: SpeakerOptions) {
    this.play = options.play ?? aplay;
    this.now = options.now ?? Date.now;
    this.tmpDir = options.tmpDir ?? os.tmpdir();
  }

  /** Only the chime ("I heard you"), in the queue like everything else. */
  async chime(): Promise<void> {
    this.pending++;
    const result = this.queue.then(() => this.playChime(this.options.device()));
    this.queue = result.then(() => undefined).finally(() => {
      this.pending--;
      this.silentSince = this.now();
    });
    await this.queue;
  }

  /** Never throws: a broken chime must not cost the answer. */
  private async playChime(device: string | null): Promise<boolean> {
    const chime = this.options.chime;
    if (!chime || !fs.existsSync(chime)) {
      return false;
    }
    try {
      await this.play(chime, device);
      return true;
    } catch (error: any) {
      console.error("[voice] chime failed:", error?.message ?? error);
      return false;
    }
  }

  /** Utterances waiting or playing right now. */
  queued(): number {
    return this.pending;
  }

  /** Uschi talks, or did a moment ago: what the mic hears may be herself. */
  speaking(): boolean {
    return this.pending > 0 || this.now() - this.silentSince < ECHO_MS;
  }

  /**
   * Queues one WAV buffer. The promise settles when this utterance has
   * played (true) or failed (false) - it never rejects.
   */
  enqueue(wav: Buffer): Promise<boolean> {
    this.pending++;
    const file = path.join(this.tmpDir, `uschi-say-${process.pid}-${++this.counter}.wav`);
    const run = async (): Promise<boolean> => {
      try {
        fs.writeFileSync(file, wav);
        const device = this.options.device();
        if (await this.playChime(device)) {
          await new Promise((resolve) => setTimeout(resolve, CHIME_PAUSE_MS));
        }
        await this.play(file, device);
        return true;
      } catch (error: any) {
        console.error("[voice] playback failed:", error?.message ?? error);
        return false;
      } finally {
        this.pending--;
        this.silentSince = this.now();
        fs.rm(file, { force: true }, () => {});
      }
    };
    const result = this.queue.then(run);
    this.queue = result.then(() => undefined);
    return result;
  }
}
