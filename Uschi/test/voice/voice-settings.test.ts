import { describe, it, expect } from "vitest";
import { EventEmitter } from "events";
import fs from "fs";
import os from "os";
import path from "path";
import { VoiceSettings, validSensitivity, wakeLevelFor } from "../../src/voice/voice-settings";
import { VoiceChild } from "../../src/voice/voice-child";

describe("VoiceSettings", () => {
  it("listens by default and remembers the switch across restarts", () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mute-")), "data", "voice.json");
    const mute = new VoiceSettings(file);
    expect(mute.muted()).toBe(false);
    mute.set({ muted: true });
    expect(new VoiceSettings(file).muted()).toBe(true);
    mute.set({ muted: false });
    expect(new VoiceSettings(file).muted()).toBe(false);
  });
});

describe("sensitivity", () => {
  it("defaults to 7 and is kept next to the mute switch", () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "voice-")), "voice.json");
    fs.writeFileSync(file, JSON.stringify({ muted: true })); // written before the slider existed
    const settings = new VoiceSettings(file);
    expect(settings.sensitivity()).toBe(7);
    settings.set({ sensitivity: 3 });
    expect(new VoiceSettings(file).sensitivity()).toBe(3);
    expect(new VoiceSettings(file).muted()).toBe(true);
    fs.writeFileSync(file, JSON.stringify({ sensitivity: 99 }));
    expect(new VoiceSettings(file).sensitivity()).toBe(7);
  });

  it("turns into the loudness a wake word needs", () => {
    expect([1, 4, 7, 10].map((s) => wakeLevelFor(s, 400))).toEqual([1600, 800, 400, 200]);
    expect([0, 11, 2.5, "5", null].some(validSensitivity)).toBe(false);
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
