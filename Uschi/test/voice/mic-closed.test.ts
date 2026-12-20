import { describe, it, expect } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { micClosed, waitForMicClosed } from "../../src/voice/mic-closed";

function asound(streams: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "asound-"));
  for (const [file, text] of Object.entries(streams)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

describe("micClosed", () => {
  it("is true only when no card records; playback does not matter", () => {
    const playing = { "card2/pcm0p/sub0/status": "state: RUNNING\n" };
    const card2 = { ...playing, "card2/pcm0c/sub0/status": "closed\n" };
    expect(micClosed(asound({ ...card2, "card3/pcm0c/sub0/status": "closed\n" }))).toBe(true);
    expect(micClosed(asound({ ...card2, "card3/pcm0c/sub0/status": "state: RUNNING\n" }))).toBe(false);
  });

  it("is true without sound cards", () => {
    expect(micClosed("/does/not/exist")).toBe(true);
  });

  it("waits for the mic to close and gives up when it does not", async () => {
    let asked = 0;
    expect(await waitForMicClosed(() => ++asked > 2)).toBe(true);
    expect(await waitForMicClosed(() => false, 150)).toBe(false);
  });
});
