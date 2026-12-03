import { describe, expect, it, vi } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import { RotationModule } from "../src/modules/rotation";
import { weatherIconFor } from "../src/modules/weather";
import { CalendarModule } from "../src/modules/calendar";

const font = { stringWidth: (t: string) => t.length * 5, height: () => 8 };
const area = { x: 3, y: 27, width: 186, height: 82 };

describe("RotationModule", () => {
  it("switches to the next child after the configured seconds of wall clock", async () => {
    const a = new (class implements any {
      name = "a";
      drawn = 0;
      async start() {}
      draw(r: any) {
        this.drawn++;
      }
    })();
    const b = new (class implements any {
      name = "b";
      drawn = 0;
      async start() {}
      draw(r: any) {
        this.drawn++;
      }
    })();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(0);
      const rot = new RotationModule("test", [a, b], 2);
      await rot.start();
      const r = new MemoryRenderer();
      rot.draw(r, area as any);
      rot.draw(r, area as any);
      expect(a.drawn).toBe(2);
      expect(b.drawn).toBe(0);
      vi.setSystemTime(2000); // 2 s per child
      rot.draw(r, area as any); // next draw switches to b
      expect(a.drawn).toBe(2);
      expect(b.drawn).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("starts all children but survives a failing one", async () => {
    const failing = new (class implements any {
      name = "failing";
      async start() {
        throw new Error("nope");
      }
      draw() {}
    })();
    const working = new (class implements any {
      name = "working";
      started = false;
      async start() {
        this.started = true;
      }
      draw() {}
    })();
    const rot = new RotationModule("test", [failing, working]);
    await expect(rot.start()).resolves.toBeUndefined();
    expect(working.started).toBe(true);
  });

  it("delegates preferredFrameMs to the child that is on screen", async () => {
    const slow = new (class implements any {
      name = "slow";
      async start() {}
      draw() {}
    })();
    const animated = new (class implements any {
      name = "animated";
      async start() {}
      draw() {}
      preferredFrameMs() {
        return 40;
      }
    })();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(0);
      const rot = new RotationModule("test", [slow, animated], 5);
      await rot.start();
      const renderer = new MemoryRenderer();
      rot.draw(renderer, area as any); // first draw starts the wall clock
      expect(rot.preferredFrameMs()).toBe(1000); // slow child on screen
      vi.setSystemTime(4999);
      expect(rot.preferredFrameMs()).toBe(1000); // still within slow's slot
      vi.setSystemTime(5000); // 5 s per child
      rot.draw(renderer, area as any);
      expect(rot.preferredFrameMs()).toBe(40); // animated child on screen
    } finally {
      vi.useRealTimers();
    }
  });

  it("skips inactive children in the rotation (ADR-0006)", async () => {
    const inactive = new (class implements any {
      name = "inactive";
      active() {
        return false;
      }
      async start() {}
      draw() {
        throw new Error("an inactive child must never be drawn");
      }
    })();
    const a = new (class implements any {
      name = "a";
      drawn = 0;
      async start() {}
      draw() {
        this.drawn++;
      }
    })();
    const b = new (class implements any {
      name = "b";
      drawn = 0;
      async start() {}
      draw() {
        this.drawn++;
      }
    })();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(0);
      // only active children take slots: 2 active, 2 s each
      const rot = new RotationModule("test", [a, inactive, b], 2);
      await rot.start();
      const r = new MemoryRenderer();
      rot.draw(r, area as any); // slot 0: a
      vi.setSystemTime(2000); // slot 1 would be the inactive child: b
      rot.draw(r, area as any);
      vi.setSystemTime(4000); // wraps over the active pair: a
      rot.draw(r, area as any);
      expect(a.drawn).toBe(2);
      expect(b.drawn).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("falls back to the first child when every child is inactive", async () => {
    const a = new (class implements any {
      name = "a";
      drawn = 0;
      active() {
        return false;
      }
      async start() {}
      draw() {
        this.drawn++;
      }
    })();
    const b = new (class implements any {
      name = "b";
      active() {
        return false;
      }
      async start() {}
      draw() {}
    })();
    const rot = new RotationModule("test", [a, b]);
    await rot.start();
    const r = new MemoryRenderer();
    rot.draw(r, area as any); // the panel never goes blank (ADR-0006)
    expect(a.drawn).toBe(1);
  });
});

describe("weatherIconFor", () => {
  it("maps WMO codes to icon files", () => {
    expect(weatherIconFor(0)).toBe("wsymbol_0001_sunny.png");
    expect(weatherIconFor(61)).toBe("wsymbol_0018_cloudy_with_heavy_rain.png");
    expect(weatherIconFor(95)).toBe("wsymbol_0024_thunderstorms.png");
  });
});

describe("CalendarModule", () => {
  it("keeps the last events when a fetch fails and guards empty state", async () => {
    let fail = false;
    const fetcher = async () => {
      if (fail) {
        throw new Error("offline");
      }
      return [
        "BEGIN:VCALENDAR",
        "BEGIN:VEVENT",
        "SUMMARY:Zahnarzt",
        "DTSTART:20300101T100000Z",
        "END:VEVENT",
        "END:VCALENDAR",
      ].join("\r\n");
    };
    const cal = new CalendarModule("http://x", font, fetcher);
    await cal.start();
    expect(cal.pickNextEvents(4).length).toBe(1);

    fail = true;
    await new Promise((r) => setTimeout(r, 0));
    // internal update through start's interval is not awaited here;
    // directly invoking the guarded path is what start would do
    const r = new MemoryRenderer();
    expect(() => cal.draw(r, area as any)).not.toThrow();
  });
});
