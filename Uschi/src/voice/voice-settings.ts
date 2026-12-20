import fs from "fs";
import path from "path";

export const MIN_SENSITIVITY = 1;
export const MAX_SENSITIVITY = 10;
/** the wake word's configured loudness limit applies unchanged here */
export const DEFAULT_SENSITIVITY = 7;

/**
 * How loud "Hey Uschi" must be at this sensitivity: the base limit at 7,
 * doubled every three steps down (1 = four times as loud), halved at 10.
 */
export function wakeLevelFor(sensitivity: number, base: number): number {
  return Math.round(base * 2 ** ((DEFAULT_SENSITIVITY - sensitivity) / 3));
}

export function validSensitivity(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= MIN_SENSITIVITY && (value as number) <= MAX_SENSITIVITY;
}

interface State {
  muted: boolean;
  sensitivity: number;
}

/**
 * VoiceSettings (#2): what the frontends switch at runtime - "nicht
 * zuhören" (while muted the mic process is not running at all, so nothing
 * is recorded or analysed) and the wake-word sensitivity. Every start of
 * the webserver begins muted: the mic only opens when someone switches it
 * on, so that choice is deliberately not saved. The sensitivity lives in
 * data/ (deploy-excluded) and survives restarts. The webserver writes it;
 * the mic process reads it on every wake word, so a moved slider counts at
 * once.
 */
export class VoiceSettings {
  private state: State;

  constructor(private file: string) {
    this.state = this.read();
  }

  muted(): boolean {
    return this.state.muted;
  }

  sensitivity(): number {
    return this.state.sensitivity;
  }

  setMuted(muted: boolean): void {
    this.state.muted = muted;
  }

  /** Takes effect even when the file cannot be written; then it throws. */
  setSensitivity(sensitivity: number): void {
    this.state.sensitivity = sensitivity;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ sensitivity: this.state.sensitivity }, null, 2) + "\n");
    fs.renameSync(tmp, this.file);
  }

  private read(): State {
    let saved: any = null;
    try {
      saved = JSON.parse(fs.readFileSync(this.file, "utf8"));
    } catch {
      // no file yet: the default sensitivity
    }
    return {
      muted: true,
      sensitivity: validSensitivity(saved?.sensitivity) ? saved.sensitivity : DEFAULT_SENSITIVITY,
    };
  }
}

/** data/voice.json at the repo root, from dist/voice/ or src/voice/ */
export const VOICE_SETTINGS_FILE = path.resolve(import.meta.dirname, "..", "..", "..", "data", "voice.json");
