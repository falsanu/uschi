import { describe, it, expect } from "vitest";
import { Ears, EARS_MAX_AGE_MS } from "../../src/voice/ears";

describe("Ears", () => {
  it("believes a report only for a while", () => {
    let now = 0;
    const ears = new Ears(() => now);
    expect(ears.listening()).toBe(false);
    ears.report(true);
    expect(ears.listening()).toBe(true);
    now = EARS_MAX_AGE_MS;
    expect(ears.listening()).toBe(false); // the mic process went silent
    ears.report(true);
    ears.report(false);
    expect(ears.listening()).toBe(false);
  });
});
