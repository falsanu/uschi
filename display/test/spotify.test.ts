import { describe, expect, it, vi } from "vitest";
import { MemoryRenderer } from "@uschi/renderer";
import {
  SpotifyModule,
  SpotifyClient,
  CurrentlyPlaying,
  Pixel,
  pickCoverUrl,
} from "../src/modules/spotify";

const font = { stringWidth: (t: string) => t.length * 5, height: () => 8 };
const smallFont = { stringWidth: (t: string) => t.length * 4, height: () => 6 };
const area = { x: 3, y: 27, width: 186, height: 82 };

/** Injectable fake Spotify: everything is settable per test. */
class FakeClient implements SpotifyClient {
  playing: CurrentlyPlaying | null | Error = track();
  coverError = false;
  coverCalls: string[] = [];

  async currentlyPlaying(): Promise<CurrentlyPlaying | null> {
    if (this.playing instanceof Error) {
      throw this.playing;
    }
    return this.playing;
  }

  async cover(url: string): Promise<Buffer> {
    this.coverCalls.push(url);
    if (this.coverError) {
      throw new Error("404");
    }
    return Buffer.from("fake jpg");
  }
}

function track(overrides: Partial<CurrentlyPlaying> = {}): CurrentlyPlaying {
  return {
    is_playing: true,
    progress_ms: 60_000,
    item: {
      name: "Track A",
      duration_ms: 120_000,
      artists: [{ name: "Künstlerin" }],
      album: {
        images: [
          { url: "https://cdn/640.jpg", width: 640, height: 640 },
          { url: "https://cdn/300.jpg", width: 300, height: 300 },
        ],
      },
    },
    ...overrides,
  } as CurrentlyPlaying;
}

/** 2x2 red cover, twice the size of the fake font metrics. */
const fakeCover: Pixel[][] = [
  [
    { r: 255, g: 0, b: 0, a: 255 },
    { r: 255, g: 0, b: 0, a: 255 },
  ],
  [
    { r: 255, g: 0, b: 0, a: 255 },
    { r: 255, g: 0, b: 0, a: 255 },
  ],
];

function module(client: FakeClient): SpotifyModule {
  return new SpotifyModule(
    client,
    { textFont: font, smallFont },
    async () => fakeCover
  );
}

describe("pickCoverUrl", () => {
  it("prefers the smallest cover that fills the target, falls back to the largest", () => {
    expect(
      pickCoverUrl([
        { url: "https://cdn/640.jpg", width: 640 },
        { url: "https://cdn/300.jpg", width: 300 },
      ])
    ).toBe("https://cdn/300.jpg");
    // 64 px still fills the 60 px target
    expect(pickCoverUrl([{ url: "https://cdn/64.jpg", width: 64 }])).toBe(
      "https://cdn/64.jpg"
    );
    expect(pickCoverUrl([])).toBe("");
  });
});

describe("SpotifyModule", () => {
  it("is active with a track, inactive on 204, and shows the centered idle line", async () => {
    const client = new FakeClient();
    const mod = module(client);
    expect(mod.active()).toBe(false); // before the first poll

    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(0);
      await mod.start();
      expect(mod.active()).toBe(true);

      client.playing = null; // 204: nothing playing
      await mod.start(); // guarded poll path
      expect(mod.active()).toBe(false);

      const r = new MemoryRenderer();
      mod.draw(r, area as any);
      const idle = r.textOps.find((op) => op.text.includes("nichts läuft"));
      expect(idle).toBeDefined();
      // centered: area.x + (area.width - textWidth) / 2
      expect(idle!.x).toBe(3 + Math.floor((186 - "Spotify • nichts läuft".length * 4) / 2));
    } finally {
      vi.useRealTimers();
    }
  });

  it("draws artist, title and the interpolated progress bar", async () => {
    const client = new FakeClient();
    const mod = module(client);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(0);
      await mod.start(); // poll at t=0: progress 60s of 120s
      vi.setSystemTime(1000); // one second of wall clock advances the bar

      const r = new MemoryRenderer();
      mod.draw(r, area as any);
      expect(r.textOps.map((op) => op.text)).toContain("Künstlerin");
      expect(r.textOps.map((op) => op.text)).toContain("Track A");
      // cover loaded: indent 64 -> text starts right of the cover
      expect(r.textOps.find((op) => op.text === "Track A")!.x).toBe(3 + 64);
      // bar: offsetY 38 + 2 lines -> y 58, filled = (122-2) * 61/120
      expect(r.pixel(3 + 64 + 1, 59)).not.toBe(0); // inside the filled part
      expect(r.pixel(3 + 64 + 100, 59)).toBe(0); // beyond the fill
    } finally {
      vi.useRealTimers();
    }
  });

  it("freezes the bar and dims the display while paused", async () => {
    const client = new FakeClient();
    client.playing = track({ is_playing: false, progress_ms: 60_000 });
    const mod = module(client);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(0);
      await mod.start();
      vi.setSystemTime(5000); // paused: the wall clock must not advance

      const r = new MemoryRenderer();
      mod.draw(r, area as any);
      expect(r.readFgColor()).toBe(0x808080); // dimmed gray
      // frozen: filled = (122-2) * 60/120 = 60 pixels, 61st stays dark
      expect(r.pixel(3 + 64 + 60, 59)).not.toBe(0);
      expect(r.pixel(3 + 64 + 61, 59)).toBe(0);
      expect(mod.active()).toBe(true); // paused still takes a rotation slot
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the last data when the API fails", async () => {
    const client = new FakeClient();
    const mod = module(client);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(0);
      await mod.start();
      expect(mod.active()).toBe(true);

      client.playing = new Error("network down");
      await mod.start(); // the guarded poll keeps the last track
      expect(mod.active()).toBe(true);
      const r = new MemoryRenderer();
      mod.draw(r, area as any);
      expect(r.textOps.map((op) => op.text)).toContain("Track A");
    } finally {
      vi.useRealTimers();
    }
  });

  it("continues text-only when the cover fails and scrolls long titles", async () => {
    const client = new FakeClient();
    client.coverError = true;
    client.playing = track({
      item: {
        name: "Ein sehr langer Titel der nicht in eine Zeile passt",
        duration_ms: 120_000,
        artists: [{ name: "Künstlerin" }],
      },
    });
    const mod = module(client);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(0);
      await mod.start();
      // no cover: full width, the title line sits at offsetY 54 + LINE
      const r = new MemoryRenderer();
      mod.draw(r, area as any);
      expect(r.textOps.find((op) => op.text === "Künstlerin")!.x).toBe(3);
      const titleAt = (renderer: MemoryRenderer) =>
        renderer.textOps.find((op) => op.y === 64)!.text;
      const first = titleAt(r);

      vi.setSystemTime(1000); // one char per second of wall clock
      const r2 = new MemoryRenderer();
      mod.draw(r2, area as any);
      expect(titleAt(r2)).not.toBe(first); // the long title scrolls
    } finally {
      vi.useRealTimers();
    }
  });
});
