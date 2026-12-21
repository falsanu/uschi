import { describe, it, expect, vi } from "vitest";
import { VoiceService, filenameFor, BannerLine } from "../../src/voice/voice-service";

function setup(overrides: { configured?: boolean; transcribe?: () => Promise<string>; played?: boolean } = {}) {
  const banners: BannerLine[][] = [];
  const enqueued: Buffer[] = [];
  const service = new VoiceService({
    mistral: {
      configured: () => overrides.configured ?? true,
      speak: vi.fn(async (text: string) => Buffer.from(`wav:${text}`)),
      transcribe: vi.fn(overrides.transcribe ?? (async () => "Uschi starte Wetter")),
    },
    assistant: { handle: vi.fn(async () => ({ reply: "Okay, ich starte Wetter.", via: "fastpath" as const, actions: [], followUp: true })) },
    speaker: {
      enqueue: vi.fn(async (wav: Buffer) => {
        enqueued.push(wav);
        return overrides.played ?? true;
      }),
      queued: () => enqueued.length,
    },
    showBanner: (lines) => {
      banners.push(lines);
      return true;
    },
  });
  return { service, banners, enqueued };
}

describe("VoiceService", () => {
  it("says a text through the queue", async () => {
    const { service, enqueued } = setup();
    expect(await service.say("Hallo")).toEqual({ spoken: true });
    expect(enqueued.map(String)).toEqual(["wav:Hallo"]);
  });

  it("refuses to speak without a key or text", async () => {
    expect((await setup({ configured: false }).service.say("x")).spoken).toBe(false);
    expect((await setup().service.say("  ")).spoken).toBe(false);
  });

  it("audio: transcript + answer on the matrix, the answer spoken", async () => {
    const { service, banners, enqueued } = setup();
    const result = await service.handleAudio(Buffer.from("RIFF"), "audio/wav", { wait: true });
    expect(result).toMatchObject({ transcript: "Uschi starte Wetter", reply: "Okay, ich starte Wetter.", spoken: true });
    expect(banners[0].map((l) => l.text)).toEqual(["Uschi starte Wetter", "Okay, ich starte Wetter."]);
    expect(enqueued.map(String)).toEqual(["wav:Okay, ich starte Wetter."]);
  });

  it("shows 'Keine Verbindung' when STT fails, no crash", async () => {
    const { service, banners } = setup({ transcribe: async () => Promise.reject(new Error("offline")) });
    const result = await service.handleAudio(Buffer.from("RIFF"));
    expect(result.error).toBe("transcription failed");
    expect(banners[0][0].text).toMatch(/Keine Verbindung/);
  });

  it("invites a reply only when the answer was heard", async () => {
    expect((await setup().service.handleText("Wie spät ist es?", { wait: true })).followUp).toBe(true);
    expect((await setup({ played: false }).service.handleText("Wie spät ist es?", { wait: true })).followUp).toBe(false);
  });

  it("maps upload types to file names Mistral understands", () => {
    expect(filenameFor("audio/webm;codecs=opus")).toBe("voice.webm");
    expect(filenameFor("audio/mp4")).toBe("voice.m4a");
    expect(filenameFor(undefined)).toBe("voice.wav");
  });
});
