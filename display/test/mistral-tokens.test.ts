import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  MistralClient,
  readTokenLedger,
  tokenDayKey,
  MISTRAL_TOKENS_FILE,
} from "../src/mistral";

/** A transport reply with a usage block, the shape Mistral returns. */
function reply(usage: unknown, content = "Hallo") {
  return {
    data: { choices: [{ message: { content } }], usage },
  };
}

function makeClient(tokenFile: string, usage: unknown, now = () => new Date("2026-12-04T10:00:00")) {
  const transport = vi.fn().mockResolvedValue(reply(usage));
  return {
    transport,
    client: new MistralClient({
      apiKey: "key",
      transport,
      tokenFile,
      now,
    }),
  };
}

describe("tokenDayKey", () => {
  it("formats a local date as YYYY-MM-DD", () => {
    expect(tokenDayKey(new Date(2026, 11, 4, 23, 30))).toBe("2026-12-04");
    expect(tokenDayKey(new Date(2026, 0, 1))).toBe("2026-01-01");
  });
});

describe("readTokenLedger", () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "uschi-tokens-"));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("resolves the deploy-excluded ledger path at the repo root", () => {
    expect(MISTRAL_TOKENS_FILE.replace(/\\/g, "/")).toMatch(/\/data\/mistral-tokens\.json$/);
    expect(path.resolve(MISTRAL_TOKENS_FILE, "..")).toMatch(/\/data$/);
  });

  it("returns null for a missing or broken file", () => {
    const file = path.join(dir, "tokens.json");
    expect(readTokenLedger(file)).toBeNull();
    fs.writeFileSync(file, "{ not json");
    expect(readTokenLedger(file)).toBeNull();
    fs.writeFileSync(file, JSON.stringify({ nope: true }));
    expect(readTokenLedger(file)).toBeNull();
  });

  it("reads total and the per-day split", () => {
    const file = path.join(dir, "tokens.json");
    fs.writeFileSync(
      file,
      JSON.stringify({
        total: 30,
        byDay: { "2026-12-03": { prompt: 10, completion: 20, total: 30 } },
      })
    );
    expect(readTokenLedger(file)).toEqual({
      total: 30,
      byDay: { "2026-12-03": { prompt: 10, completion: 20, total: 30 } },
    });
  });

  it("skips broken days without zeroing the rest", () => {
    const file = path.join(dir, "tokens.json");
    fs.writeFileSync(
      file,
      JSON.stringify({
        total: 30,
        byDay: {
          "garbage": { prompt: 1, completion: 1, total: 2 },
          "2026-12-03": { prompt: "x", completion: 20, total: 30 },
        },
      })
    );
    expect(readTokenLedger(file)).toEqual({
      total: 30,
      byDay: { "2026-12-03": { prompt: 0, completion: 20, total: 30 } },
    });
  });
});

describe("MistralClient token counting", () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "uschi-tokens-"));
    file = path.join(dir, "mistral-tokens.json");
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("writes the usage of a chat into the ledger", async () => {
    const { client } = makeClient(file, { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 });
    await client.chat({ system: "sys", user: "usr" });
    expect(readTokenLedger(file)).toEqual({
      total: 20,
      byDay: { "2026-12-04": { prompt: 12, completion: 8, total: 20 } },
    });
  });

  it("accumulates across calls and days", async () => {
    const { client } = makeClient(file, { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 });
    await client.chat({ system: "sys", user: "usr" });
    await client.chat({ system: "sys", user: "usr" });

    const nextDay = new MistralClient({
      apiKey: "key",
      transport: vi.fn().mockResolvedValue(reply({ prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 })),
      tokenFile: file,
      now: () => new Date("2026-12-05T10:00:00"),
    });
    await nextDay.chat({ system: "sys", user: "usr" });

    expect(readTokenLedger(file)).toEqual({
      total: 35,
      byDay: {
        "2026-12-04": { prompt: 20, completion: 10, total: 30 },
        "2026-12-05": { prompt: 3, completion: 2, total: 5 },
      },
    });
  });

  it("counts even when the reply has no message content", async () => {
    const transport = vi.fn().mockResolvedValue(
      reply({ prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 }, null)
    );
    const client = new MistralClient({
      apiKey: "key",
      transport,
      tokenFile: file,
      now: () => new Date("2026-12-04T10:00:00"),
    });
    // the API call happened, the tokens are spent - the missing content
    // must not cost the ledger the entry
    await expect(client.chat({ system: "sys", user: "usr" })).rejects.toThrow(
      /no message content/
    );
    expect(readTokenLedger(file)?.total).toBe(10);
  });

  it("derives total_tokens from the split when only prompt/completion are set", async () => {
    const { client } = makeClient(file, { prompt_tokens: 9, completion_tokens: 6 });
    await client.chat({ system: "sys", user: "usr" });
    expect(readTokenLedger(file)?.byDay["2026-12-04"]).toEqual({
      prompt: 9,
      completion: 6,
      total: 15,
    });
  });

  it("writes no file when the response carries no usage block", async () => {
    const { client } = makeClient(file, undefined);
    await client.chat({ system: "sys", user: "usr" });
    expect(fs.existsSync(file)).toBe(false);
  });

  it("starts at 0 when the ledger file is broken, overwriting it", async () => {
    fs.writeFileSync(file, "{ broken json");
    const { client } = makeClient(file, { prompt_tokens: 4, completion_tokens: 1, total_tokens: 5 });
    await client.chat({ system: "sys", user: "usr" });
    expect(readTokenLedger(file)).toEqual({
      total: 5,
      byDay: { "2026-12-04": { prompt: 4, completion: 1, total: 5 } },
    });
  });

  it("never endangers the chat when the ledger cannot be written", async () => {
    // a regular file where the ledger directory should be: mkdirSync
    // fails with ENOTDIR, the failure is logged and swallowed, the chat
    // still returns its content
    fs.writeFileSync(path.join(dir, "blocker"), "a regular file");
    const { client } = makeClient(path.join(dir, "blocker", "mistral-tokens.json"), {
      prompt_tokens: 1,
      completion_tokens: 1,
      total_tokens: 2,
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const content = await client.chat({ system: "sys", user: "usr" });
      expect(content).toBe("Hallo");
      expect(errorSpy).toHaveBeenCalledWith(
        "[Mistral] token counting failed:",
        expect.stringMatching(/EEXIST|ENOTDIR/)
      );
    } finally {
      errorSpy.mockRestore();
    }
  });
});
