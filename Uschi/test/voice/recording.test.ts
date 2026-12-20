import { describe, it, expect } from "vitest";
import { UtteranceRecorder, wavFromPcm, rms } from "../../src/voice/recording";

/** 100 ms of 16 kHz mono PCM at a constant amplitude. */
function chunk(amplitude: number): Buffer {
  const buffer = Buffer.alloc(1600 * 2);
  for (let i = 0; i < 1600; i++) buffer.writeInt16LE(i % 2 ? amplitude : -amplitude, i * 2);
  return buffer;
}

describe("recording", () => {
  it("wraps PCM in a valid WAV header", () => {
    const wav = wavFromPcm(Buffer.alloc(320));
    expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
    expect(wav.toString("ascii", 8, 12)).toBe("WAVE");
    expect(wav.readUInt32LE(24)).toBe(16000);
    expect(wav.readUInt32LE(40)).toBe(320);
    expect(wav.length).toBe(364);
  });

  it("measures loudness", () => {
    expect(rms(chunk(0))).toBe(0);
    expect(rms(chunk(1000))).toBe(1000);
  });

  it("ends an utterance after 1.5 s of silence following speech", () => {
    const rec = new UtteranceRecorder();
    for (let i = 0; i < 10; i++) expect(rec.feed(chunk(3000))).toBe("listening");
    for (let i = 0; i < 14; i++) expect(rec.feed(chunk(10))).toBe("listening");
    expect(rec.feed(chunk(10))).toBe("done");
    expect(rec.wav().length).toBe(44 + 25 * 3200);
  });

  it("stops at the hard limit of 10 s", () => {
    const rec = new UtteranceRecorder();
    let state = "listening";
    let n = 0;
    while (state === "listening") {
      state = rec.feed(chunk(3000));
      n++;
    }
    expect(state).toBe("done");
    expect(n).toBe(100);
  });

  it("keeps the audio during the chime, but does not take it for speech", () => {
    const rec = new UtteranceRecorder();
    rec.paused = true;
    for (let i = 0; i < 5; i++) expect(rec.feed(chunk(3000))).toBe("listening");
    rec.paused = false;
    for (let i = 0; i < 44; i++) expect(rec.feed(chunk(10))).toBe("listening");
    expect(rec.feed(chunk(10))).toBe("no-speech");
    expect(rec.wav().length).toBe(44 + 50 * 3200);
  });

  it("gives up when nobody speaks", () => {
    const rec = new UtteranceRecorder();
    let state = "listening";
    let n = 0;
    while (state === "listening") {
      state = rec.feed(chunk(10));
      n++;
    }
    expect(state).toBe("no-speech");
    expect(n).toBe(50);
  });
});
