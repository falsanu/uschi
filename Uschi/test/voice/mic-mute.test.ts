import { describe, it, expect } from "vitest";
import { EventEmitter } from "events";
import fs from "fs";
import os from "os";
import path from "path";
import { MicMute } from "../../src/voice/mic-mute";
import { VoiceChild } from "../../src/voice/voice-child";

describe("MicMute", () => {
  it("listens by default and remembers the switch across restarts", () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mute-")), "data", "voice.json");
    const mute = new MicMute(file);
    expect(mute.muted()).toBe(false);
    mute.set(true);
    expect(new MicMute(file).muted()).toBe(true);
    mute.set(false);
    expect(new MicMute(file).muted()).toBe(false);
  });
});

describe("VoiceChild stop/start", () => {
  function setup() {
    const procs: any[] = [];
    const child = new VoiceChild("node", [], () => {
      const proc: any = new EventEmitter();
      proc.pid = procs.length + 1;
      proc.kills = [];
      proc.kill = (signal: string) => proc.kills.push(signal) > 0;
      procs.push(proc);
      return proc;
    });
    return { child, procs };
  }

  it("ends the mic process and does not respawn it", () => {
    const { child, procs } = setup();
    child.start();
    child.stop();
    expect(procs[0].kills).toEqual(["SIGTERM"]);
    procs[0].emit("exit", 0, null);
    expect(child.running()).toBe(false);
    expect(procs).toHaveLength(1);
  });

  it("restarts at once when switched on before the old process is gone", () => {
    const { child, procs } = setup();
    child.start();
    child.stop();
    child.start();
    expect(procs).toHaveLength(1); // never two processes on one mic
    procs[0].emit("exit", 0, null);
    expect(procs).toHaveLength(2);
    expect(child.running()).toBe(true);
  });
});
