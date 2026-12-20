import { describe, it, expect } from "vitest";
import { EventEmitter } from "events";
import { PassThrough } from "stream";
import { MicLoop } from "../../src/voice/mic-loop";

function fakeProcess() {
  const proc: any = new EventEmitter();
  proc.stdout = new PassThrough();
  proc.stderr = new PassThrough();
  proc.stdin = new PassThrough();
  // like arecord: a SIGTERM mid-read exits 1 ("interrupted system call")
  proc.kill = () => {
    proc.emit("exit", 1, null);
    return true;
  };
  return proc;
}

function chunk(amplitude: number): Buffer {
  const buffer = Buffer.alloc(3200);
  for (let i = 0; i < 1600; i++) buffer.writeInt16LE(i % 2 ? amplitude : -amplitude, i * 2);
  return buffer;
}

describe("MicLoop", () => {
  it("push-to-talk: records on demand, posts the utterance, frees the mic", async () => {
    const spawned: Array<{ command: string; proc: any }> = [];
    const posts: Array<{ path: string; body: any }> = [];
    const loop = new MicLoop({
      device: "plughw:CARD=Device,DEV=0",
      wakeword: null,
      post: async (path, body) => {
        posts.push({ path, body });
      },
      spawn: (command) => {
        const proc = fakeProcess();
        spawned.push({ command, proc });
        return proc;
      },
    });
    loop.start();
    expect(spawned).toHaveLength(0); // no wake word: the mic stays closed

    expect(loop.listen()).toBe(true);
    expect(loop.listen()).toBe(false); // one utterance at a time
    expect(spawned[0].command).toBe("arecord");
    for (let i = 0; i < 5; i++) loop.onChunk(chunk(3000));
    for (let i = 0; i < 15; i++) loop.onChunk(chunk(0));
    await new Promise((r) => setTimeout(r, 10));

    const voicePost = posts.find((p) => p.path.startsWith("/api/voice?"));
    expect(voicePost?.path).toBe("/api/voice?wait=1");
    expect((voicePost?.body as Buffer).toString("ascii", 0, 4)).toBe("RIFF");
    expect(posts[0]).toMatchObject({ path: "/api/voice/banner", body: { kind: "listening" } });
    expect(loop.listen()).toBe(true); // idle again
    // freeing the mic on purpose is no "Kein Mikrofon"
    expect(posts.some((p) => p.body?.kind === "error")).toBe(false);
  });

  it("reports a mic that fails on its own", async () => {
    const procs: any[] = [];
    const posts: any[] = [];
    const loop = new MicLoop({
      device: "plughw:CARD=Device,DEV=0",
      wakeword: null,
      post: async (_path, body) => void posts.push(body),
      spawn: () => {
        const proc = fakeProcess();
        procs.push(proc);
        return proc;
      },
    });
    loop.listen();
    procs[0].emit("exit", 1, null);
    expect(posts.at(-1)).toMatchObject({ kind: "error", text: "Kein Mikrofon" });
    expect(loop.listen()).toBe(true); // back to idle
  });

  it("wake word: feeds the helper and starts a recording on 'wake'", async () => {
    const spawned: Array<{ command: string; proc: any }> = [];
    const posts: any[] = [];
    const ears: boolean[] = [];
    const loop = new MicLoop({
      device: "plughw:CARD=Device,DEV=0",
      wakeword: { python: "python3", script: "wakeword.py", model: "hey_jarvis", threshold: 0.5 },
      post: async (path, body: any) => {
        if (path === "/api/voice/ears") ears.push(body.listening);
        else posts.push(body);
      },
      spawn: (command) => {
        const proc = fakeProcess();
        spawned.push({ command, proc });
        return proc;
      },
    });
    loop.start();
    expect(spawned.map((s) => s.command)).toEqual(["python3", "arecord"]);
    const helper = spawned[0].proc;
    const fed: Buffer[] = [];
    helper.stdin.on("data", (d: Buffer) => fed.push(d));
    loop.onChunk(chunk(10));
    await new Promise((r) => setTimeout(r, 5));
    expect(fed).toHaveLength(1);
    // the wake word is active once the model is loaded and audio arrives
    expect(ears).toEqual([]);
    helper.stdout.write("ready hey_jarvis threshold=0.5\n");
    await new Promise((r) => setTimeout(r, 5));
    expect(ears).toEqual([true]);
    // the model fires on room noise: nobody spoke, so no recording
    helper.stdout.write("wake hey_jarvis 0.81\n");
    await new Promise((r) => setTimeout(r, 5));
    expect(posts).toHaveLength(0);
    // faint sounds above the speech threshold (500) are not enough
    loop.onChunk(chunk(900));
    helper.stdout.write("wake hey_jarvis 0.81\n");
    await new Promise((r) => setTimeout(r, 5));
    expect(posts).toHaveLength(0);
    // speech longer than 2.5 s ago does not count either
    loop.onChunk(chunk(3000));
    for (let i = 0; i < 26; i++) loop.onChunk(chunk(10));
    helper.stdout.write("wake hey_jarvis 0.81\n");
    await new Promise((r) => setTimeout(r, 5));
    expect(posts).toHaveLength(0);

    loop.onChunk(chunk(3000));
    for (let i = 0; i < 5; i++) loop.onChunk(chunk(10));
    helper.stdout.write("wake hey_jarvis 0.93\n");
    await new Promise((r) => setTimeout(r, 5));
    expect(posts[0]).toMatchObject({ kind: "listening" });
    expect(loop.listen()).toBe(false); // already recording
    // the mic is unplugged: not listening any more
    spawned[1].proc.emit("exit", 1, null);
    expect(ears).toEqual([true, false]);
    loop.stop();
  });

  it("asks for the sensitivity on every wake word", () => {
    let sensitivity = 7;
    const loop = new MicLoop({
      device: "plughw:CARD=Device,DEV=0",
      wakeword: { python: "python3", script: "wakeword.py", model: "m", threshold: 0.3, minLevel: 400 },
      sensitivity: () => sensitivity,
      post: async () => {},
      spawn: fakeProcess,
    });
    loop.start();
    loop.onChunk(chunk(300));
    loop.onWake("wake m 0.9");
    sensitivity = 10; // limit 200 from now on
    loop.onWake("wake m 0.9");
    expect(loop.listen()).toBe(false); // the second one started a recording
    loop.stop();

    const strict = new MicLoop({
      device: "plughw:CARD=Device,DEV=0",
      wakeword: { python: "python3", script: "wakeword.py", model: "m", threshold: 0.3, minLevel: 400 },
      sensitivity: () => 1,
      post: async () => {},
      spawn: fakeProcess,
    });
    strict.start();
    strict.onChunk(chunk(1500));
    strict.onWake("wake m 0.9");
    expect(strict.listen()).toBe(true); // 1500 < 1600: was still idle
    strict.stop();
  });

  it("chimes on the wake word and does not take the chime for speech", async () => {
    let chimed = () => {};
    const paths: string[] = [];
    const loop = new MicLoop({
      device: "plughw:CARD=Device,DEV=0",
      wakeword: { python: "python3", script: "wakeword.py", model: "m", threshold: 0.3 },
      post: (path) => {
        paths.push(path);
        return path === "/api/voice/chime" ? new Promise((resolve) => (chimed = resolve)) : Promise.resolve();
      },
      spawn: fakeProcess,
    });
    loop.start();
    loop.onChunk(chunk(3000));
    loop.onWake("wake m 0.9");
    expect(paths).toContain("/api/voice/chime");
    // the chime itself, then silence: without the pause this would be "done"
    for (let i = 0; i < 5; i++) loop.onChunk(chunk(3000));
    for (let i = 0; i < 20; i++) loop.onChunk(chunk(0));
    expect(paths.some((p) => p.startsWith("/api/voice?"))).toBe(false);
    chimed();
    await new Promise((r) => setTimeout(r, 260));
    for (let i = 0; i < 5; i++) loop.onChunk(chunk(3000));
    for (let i = 0; i < 15; i++) loop.onChunk(chunk(0));
    await new Promise((r) => setTimeout(r, 5));
    expect(paths.filter((p) => p.startsWith("/api/voice?"))).toHaveLength(1);

    // push-to-talk on the Pi stays quiet
    const before = paths.filter((p) => p === "/api/voice/chime").length;
    loop.listen();
    expect(paths.filter((p) => p === "/api/voice/chime")).toHaveLength(before);
    loop.stop();
  });

  it("does not wake up from Uschi's own voice", async () => {
    let speaking: () => Promise<boolean> = async () => true;
    const posts: any[] = [];
    const loop = new MicLoop({
      device: "plughw:CARD=Device,DEV=0",
      wakeword: { python: "python3", script: "wakeword.py", model: "m", threshold: 0.3 },
      speaking: () => speaking(),
      post: async (path, body) => void (path === "/api/voice/banner" && posts.push(body)),
      spawn: fakeProcess,
    });
    loop.start();
    loop.onChunk(chunk(3000));
    loop.onWake("wake m 0.9");
    await new Promise((r) => setTimeout(r, 5));
    expect(posts).toEqual([]);
    // the webserver does not answer: better listen than be deaf
    speaking = async () => {
      throw new Error("timeout");
    };
    loop.onWake("wake m 0.9");
    await new Promise((r) => setTimeout(r, 5));
    expect(posts[0]).toMatchObject({ kind: "listening" });
    loop.stop();
  });

  it("reports a hanging wake-word helper and recovers", async () => {
    const procs: any[] = [];
    const ears: boolean[] = [];
    const loop = new MicLoop({
      device: "plughw:CARD=Device,DEV=0",
      wakeword: { python: "python3", script: "wakeword.py", model: "hey_jarvis", threshold: 0.5 },
      post: async (path, body: any) => {
        if (path === "/api/voice/ears") ears.push(body.listening);
      },
      spawn: () => {
        const proc = fakeProcess();
        procs.push(proc);
        return proc;
      },
    });
    loop.start();
    const helper = procs[0];
    loop.onChunk(chunk(10));
    helper.stdout.write("ready hey_jarvis threshold=0.5\n");
    await new Promise((r) => setTimeout(r, 5));
    for (let i = 0; i < 200; i++) loop.onChunk(chunk(10)); // 20 s nobody reads
    expect(ears).toEqual([true, false]);
    expect(helper.stdin.writableLength).toBeLessThan(110_000); // no endless backlog

    helper.stdin.resume(); // it reads again
    await new Promise((r) => setTimeout(r, 20));
    loop.onChunk(chunk(10));
    expect(ears).toEqual([true, false, true]);
    loop.stop();
  });

  it("without a mic it says so and does not spawn anything", () => {
    const posts: any[] = [];
    const loop = new MicLoop({ device: null, wakeword: null, post: async (_p, b) => void posts.push(b) });
    loop.start();
    expect(loop.listen()).toBe(false);
    expect(posts[0]).toMatchObject({ kind: "error" });
  });
});
