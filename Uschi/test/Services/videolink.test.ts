import { describe, expect, it } from "vitest";
import {
  fromModuleToken,
  looksLikeVideo,
  parseVideoUrl,
  probeVideoUrl,
  pushRecent,
  toModuleToken,
} from "../../src/Services/VideoService/videolink.js";

describe("parseVideoUrl", () => {
  it("accepts http(s) links", () => {
    expect(parseVideoUrl(" https://cloud.example/s/abc/download ")).toBe("https://cloud.example/s/abc/download");
    expect(parseVideoUrl("http://cam.local:8080/live.m3u8")).toBe("http://cam.local:8080/live.m3u8");
  });
  it.each(["file:///etc/passwd", "ftp://x/y.mp4", "concat:a|b", "/opt/x.mp4", "", 42, undefined])(
    "rejects %s",
    (input) => expect(parseVideoUrl(input)).toBeNull()
  );
});

describe("module token", () => {
  it("round-trips the link and ignores other modules", () => {
    expect(fromModuleToken(toModuleToken("https://a.example/v.mp4"))).toBe("https://a.example/v.mp4");
    expect(fromModuleToken("hud")).toBeNull();
    expect(fromModuleToken("url:file:///etc/passwd")).toBeNull();
    expect(fromModuleToken(undefined)).toBeNull();
  });
});

describe("looksLikeVideo", () => {
  it.each([
    ["video/mp4", "https://a/x"],
    ["video/webm; charset=binary", "https://a/x"],
    ["image/gif", "https://a/x"],
    ["application/vnd.apple.mpegurl", "https://a/x"],
    ["application/octet-stream", "https://a/clip.MP4"],
  ])("%s is a video", (type, url) => expect(looksLikeVideo(type, url)).toBe(true));
  it.each([
    ["text/html; charset=utf-8", "https://www.youtube.com/watch?v=x"],
    ["application/octet-stream", "https://a/file.zip"],
    ["image/png", "https://a/x.png"],
  ])("%s is not", (type, url) => expect(looksLikeVideo(type, url)).toBe(false));
});

describe("probeVideoUrl", () => {
  const respond = (status: number, type: string) =>
    (async () => new Response(null, { status, headers: { "content-type": type } })) as typeof fetch;

  it("accepts a video", async () => {
    expect(await probeVideoUrl("https://a/v", respond(200, "video/mp4"))).toEqual({ ok: true });
  });
  it("rejects a webpage", async () => {
    expect(await probeVideoUrl("https://a/v", respond(200, "text/html"))).toEqual({
      ok: false,
      error: "Das ist kein Video-Link",
    });
  });
  it("falls back to a ranged GET when HEAD is refused", async () => {
    const calls: string[] = [];
    const fetchFn = (async (_u: string, init: RequestInit) => {
      calls.push(init.method!);
      return init.method === "HEAD"
        ? new Response(null, { status: 405 })
        : new Response(null, { status: 206, headers: { "content-type": "video/webm" } });
    }) as unknown as typeof fetch;
    expect(await probeVideoUrl("https://a/v", fetchFn)).toEqual({ ok: true });
    expect(calls).toEqual(["HEAD", "GET"]);
  });
  it("reports unreachable hosts", async () => {
    const fetchFn = (async () => {
      throw new Error("ENOTFOUND");
    }) as unknown as typeof fetch;
    expect(await probeVideoUrl("https://a/v", fetchFn)).toEqual({ ok: false, error: "Link nicht erreichbar" });
  });
});

describe("pushRecent", () => {
  it("keeps the newest 5 without duplicates", () => {
    expect(pushRecent(["b", "a", "c"], "a")).toEqual(["a", "b", "c"]);
    expect(pushRecent(["1", "2", "3", "4", "5"], "6")).toEqual(["6", "1", "2", "3", "4"]);
  });
});
