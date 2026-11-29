import { describe, expect, it } from "vitest";
import { replaceUmlaute, roundMinutes, wrapText } from "../src";
import { ImageToIcon } from "../src";

describe("replaceUmlaute", () => {
  it("replaces lowercase and uppercase umlauts", () => {
    expect(replaceUmlaute("Übung ätzend Öfen groß")).toBe("Uebung aetzend Oefen gross");
  });

  it("keeps compound umlauts readable (Schneiderätzerei)", () => {
    expect(replaceUmlaute("Grüße")).toBe("Gruesse");
  });
});

describe("roundMinutes", () => {
  it("rounds to the nearest full hour", () => {
    const d = new Date("2026-11-29T10:31:00");
    const r = roundMinutes(d);
    expect(r.getHours()).toBe(11);
    expect(r.getMinutes()).toBe(0);
  });
});

describe("wrapText", () => {
  const font = {
    stringWidth: (t: string) => t.length * 5,
    height: () => 8,
  };

  it("wraps to a new line when the width is exceeded", () => {
    const lines = wrapText("aaaa bb cccc dddd", font, 45);
    expect(lines).toEqual(["aaaa bb", "cccc dddd"]);
  });

  it("keeps a single long word on one line", () => {
    expect(wrapText("verylongword", font, 10)).toEqual(["verylongword"]);
  });
});

describe("ImageToIcon", () => {
  it("rejects (not hangs) for a missing file", async () => {
    const icon = new ImageToIcon({
      pathToImage: "/nonexistent/nope.png",
      targetWidth: 10,
      targetHeight: 10,
    });
    await expect(icon.getPixelArrayAsync()).rejects.toBeTruthy();
  });

  it("fits any aspect ratio into target size and includes alpha", async () => {
    // wide 4x2 test image forced into 8x8 target
    const image = new ImageToIcon({
      pathToImage: "test/fixtures/wide.png",
      targetWidth: 8,
      targetHeight: 8,
    });
    const pixels = await image.getPixelArrayAsync();
    expect(pixels.length).toBe(8);
    expect(pixels[0].length).toBe(8);
    const flat = pixels.flat();
    expect(flat.every((p) => typeof p.a === "number")).toBe(true);
  }, 10000);
});
