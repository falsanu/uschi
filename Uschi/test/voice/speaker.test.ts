import { describe, it, expect } from "vitest";
import * as fs from "fs";
import { ECHO_MS, Speaker } from "../../src/voice/speaker";

describe("Speaker", () => {
  it("plays utterances strictly one after the other (FIFO)", async () => {
    const log: string[] = [];
    const releases: Array<() => void> = [];
    const speaker = new Speaker({
      device: () => "plughw:CARD=Device,DEV=0",
      play: (file, device) =>
        new Promise((resolve) => {
          log.push(`start ${fs.readFileSync(file, "utf8")} on ${device}`);
          releases.push(() => {
            log.push(`end ${fs.readFileSync(file, "utf8")}`);
            resolve();
          });
        }),
    });
    const first = speaker.enqueue(Buffer.from("eins"));
    const second = speaker.enqueue(Buffer.from("zwei"));
    expect(speaker.queued()).toBe(2);
    await new Promise((r) => setTimeout(r, 10));
    expect(log).toEqual(["start eins on plughw:CARD=Device,DEV=0"]); // the second waits
    releases[0]();
    expect(await first).toBe(true);
    await new Promise((r) => setTimeout(r, 10));
    expect(log[2]).toBe("start zwei on plughw:CARD=Device,DEV=0");
    releases[1]();
    expect(await second).toBe(true);
    expect(speaker.queued()).toBe(0);
  });

  it("counts as speaking until the echo is gone", async () => {
    let now = 1000;
    let release = () => {};
    const speaker = new Speaker({
      device: () => null,
      now: () => now,
      play: () => new Promise((resolve) => (release = resolve)),
    });
    expect(speaker.speaking()).toBe(false);
    const played = speaker.enqueue(Buffer.from("a"));
    await new Promise((r) => setTimeout(r, 5));
    now += 60_000; // however long the answer is
    expect(speaker.speaking()).toBe(true);
    release();
    await played;
    now += ECHO_MS - 1;
    expect(speaker.speaking()).toBe(true);
    now += 1;
    expect(speaker.speaking()).toBe(false);
  });

  it("survives a failing player and keeps the queue moving", async () => {
    let calls = 0;
    const speaker = new Speaker({
      device: () => null,
      play: async () => {
        calls++;
        if (calls === 1) {
          throw new Error("no card");
        }
      },
    });
    expect(await speaker.enqueue(Buffer.from("a"))).toBe(false);
    expect(await speaker.enqueue(Buffer.from("b"))).toBe(true);
  });
});
