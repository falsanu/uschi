import { describe, it, expect } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { MistralVoice, DEFAULT_TTS_MODEL, DEFAULT_TTS_VOICE, DEFAULT_TTS_EMOTION, countTokens, withEmotion } from "../../src/voice/mistral-voice";

function recorder(reply: any) {
  const calls: Array<{ url: string; body: any; headers: Record<string, string> }> = [];
  return {
    calls,
    transport: async (url: string, body: unknown, headers: Record<string, string>) => {
      calls.push({ url, body, headers });
      return reply;
    },
  };
}

describe("MistralVoice", () => {
  it("speaks with the default model and German voice, decoding base64 audio_data", async () => {
    const t = recorder({ audio_data: Buffer.from("RIFFwav").toString("base64") });
    const voice = new MistralVoice({ apiKey: "k", transport: t.transport, tokenFile: null }, {});
    const wav = await voice.speak("Hallo");
    expect(wav.toString()).toBe("RIFFwav");
    expect(t.calls[0].url).toBe("https://api.mistral.ai/v1/audio/speech");
    expect(t.calls[0].body).toEqual({
      model: DEFAULT_TTS_MODEL,
      voice_id: DEFAULT_TTS_VOICE,
      input: `[emotion=${DEFAULT_TTS_EMOTION}]Hallo`,
      response_format: "wav",
    });
    expect(t.calls[0].headers.Authorization).toBe("Bearer k");
  });

  it("takes voice and model from MISTRAL_TTS_VOICE / MISTRAL_TTS_MODEL", async () => {
    const t = recorder({ audio_data: "AA==" });
    const voice = new MistralVoice(
      { transport: t.transport, tokenFile: null },
      { MISTRAL_API_KEY: "k", MISTRAL_TTS_VOICE: "gb_jane_neutral", MISTRAL_TTS_MODEL: "voxtral-x" }
    );
    await voice.speak("Hi");
    expect(t.calls[0].body).toMatchObject({ model: "voxtral-x", voice_id: "gb_jane_neutral" });
  });

  it("tags every sentence with the emotion from MISTRAL_TTS_EMOTION, off drops it", async () => {
    const t = recorder({ audio_data: "AA==" });
    await new MistralVoice({ transport: t.transport, tokenFile: null }, { MISTRAL_API_KEY: "k", MISTRAL_TTS_EMOTION: "Excited" }).speak(
      "Erledigt! Noch was?"
    );
    expect(t.calls[0].body.input).toBe("[emotion=excited]Erledigt! [emotion=excited]Noch was?");
    await new MistralVoice({ transport: t.transport, tokenFile: null }, { MISTRAL_API_KEY: "k", MISTRAL_TTS_EMOTION: "off" }).speak(
      "Erledigt."
    );
    expect(t.calls[1].body.input).toBe("Erledigt.");
  });

  it("leaves text with its own emotion tag alone", () => {
    expect(withEmotion("[emotion=sad]Leider nicht.", "happy")).toBe("[emotion=sad]Leider nicht.");
    expect(withEmotion("Es ist 3.5 Grad warm.", "happy")).toBe("[emotion=happy]Es ist 3.5 Grad warm.");
  });

  it("throws on a reply without audio", async () => {
    const voice = new MistralVoice({ apiKey: "k", transport: recorder({}).transport, tokenFile: null }, {});
    await expect(voice.speak("x")).rejects.toThrow(/audio_data/);
  });

  it("transcribes as multipart with model, language and file", async () => {
    const t = recorder({ text: " Uschi starte Wetter ", usage: {} });
    const voice = new MistralVoice({ apiKey: "k", transport: t.transport, tokenFile: null }, {});
    expect(await voice.transcribe(Buffer.from("wav"), "voice.wav")).toBe("Uschi starte Wetter");
    const form = t.calls[0].body as FormData;
    expect(t.calls[0].url).toBe("https://api.mistral.ai/v1/audio/transcriptions");
    expect(form.get("model")).toBe("voxtral-mini-latest");
    expect(form.get("language")).toBe("de");
    expect((form.get("file") as File).name).toBe("voice.wav");
    expect(form.getAll("context_bias")).toEqual(["Uschi"]);
  });

  it("chats with tools and returns tool calls", async () => {
    const t = recorder({
      choices: [{ message: { content: "", tool_calls: [{ id: "1", function: { name: "get_status", arguments: "{}" } }] } }],
    });
    const voice = new MistralVoice({ apiKey: "k", transport: t.transport, tokenFile: null }, {});
    const answer = await voice.chat([{ role: "user", content: "Status" }], []);
    expect(answer.tool_calls?.[0].function.name).toBe("get_status");
    expect(t.calls[0].body).toMatchObject({ tool_choice: "auto", model: "mistral-small-latest" });
  });

  it("is unconfigured without a key", () => {
    expect(new MistralVoice({}, {}).configured()).toBe(false);
  });

  it("counts tokens into the shared ledger", () => {
    const file = path.join(os.tmpdir(), `uschi-tokens-${Math.random().toString(36).slice(2)}.json`);
    const day = new Date(2026, 11, 19);
    countTokens(file, { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }, day);
    countTokens(file, { total_tokens: 5 }, day);
    countTokens(file, undefined, day);
    const ledger = JSON.parse(fs.readFileSync(file, "utf8"));
    expect(ledger.total).toBe(20);
    expect(ledger.byDay["2026-12-19"]).toEqual({ prompt: 10, completion: 5, total: 20 });
    fs.rmSync(file);
  });
});
