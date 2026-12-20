/**
 * Recording helpers for the Pi's mic loop (#2): 16 kHz mono S16LE PCM
 * from arecord, a simple energy VAD that ends an utterance after 1.5 s of
 * silence (hard limit 10 s), and the WAV wrapper for the STT upload.
 */

export const SAMPLE_RATE = 16000;
const BYTES_PER_SAMPLE = 2;

/** Wraps raw S16LE mono PCM in a 44-byte WAV header. */
export function wavFromPcm(pcm: Buffer, sampleRate = SAMPLE_RATE): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16); // fmt chunk size
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * BYTES_PER_SAMPLE, 28); // byte rate
  header.writeUInt16LE(BYTES_PER_SAMPLE, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write("data", 36, "ascii");
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** Root mean square of a S16LE chunk (0..32768). */
export function rms(chunk: Buffer): number {
  const samples = Math.floor(chunk.length / BYTES_PER_SAMPLE);
  if (samples === 0) {
    return 0;
  }
  let sum = 0;
  for (let i = 0; i < samples; i++) {
    const s = chunk.readInt16LE(i * BYTES_PER_SAMPLE);
    sum += s * s;
  }
  return Math.sqrt(sum / samples);
}

export interface VadOptions {
  sampleRate: number;
  /** RMS above this counts as speech; USCHI_VAD_THRESHOLD, room/mic dependent */
  threshold: number;
  /** trailing silence that ends an utterance */
  silenceMs: number;
  /** hard limit per utterance */
  maxMs: number;
  /** give up when nobody speaks within this time after the wake word */
  noSpeechMs: number;
}

export const DEFAULT_VAD: VadOptions = {
  sampleRate: SAMPLE_RATE,
  threshold: 500,
  silenceMs: 1500,
  maxMs: 10_000,
  noSpeechMs: 5000,
};

export type VadState = "listening" | "done" | "no-speech";

/** Collects one utterance chunk by chunk and decides when it ends. */
export class UtteranceRecorder {
  private chunks: Buffer[] = [];
  private totalMs = 0;
  private silenceMs = 0;
  private heardSpeech = false;
  private options: VadOptions;
  /** loudest chunk so far - logged to tune USCHI_VAD_THRESHOLD */
  peak = 0;
  /** while true the audio is kept but not judged: Uschi's own chime is no speech */
  paused = false;

  constructor(options: Partial<VadOptions> = {}) {
    this.options = { ...DEFAULT_VAD, ...options };
  }

  feed(chunk: Buffer): VadState {
    const ms = (chunk.length / BYTES_PER_SAMPLE / this.options.sampleRate) * 1000;
    this.chunks.push(chunk);
    this.totalMs += ms;
    if (this.paused) {
      return "listening";
    }
    const level = rms(chunk);
    this.peak = Math.max(this.peak, level);
    if (level >= this.options.threshold) {
      this.heardSpeech = true;
      this.silenceMs = 0;
    } else {
      this.silenceMs += ms;
    }
    if (this.totalMs >= this.options.maxMs) {
      return this.heardSpeech ? "done" : "no-speech";
    }
    if (!this.heardSpeech) {
      return this.totalMs >= this.options.noSpeechMs ? "no-speech" : "listening";
    }
    return this.silenceMs >= this.options.silenceMs ? "done" : "listening";
  }

  /** The recorded utterance as WAV. */
  wav(): Buffer {
    return wavFromPcm(Buffer.concat(this.chunks), this.options.sampleRate);
  }
}
