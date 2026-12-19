import { describe, expect, it, vi } from "vitest";
import { footerConfigFor, parseStatusSources } from "../src/footer-config";

describe("parseStatusSources", () => {
  it("parses a comma list in order, trimming and lowercasing", () => {
    expect(parseStatusSources("fluidd, washing")).toEqual(["fluidd", "washing"]);
    expect(parseStatusSources("Washing,FLUIDD")).toEqual(["washing", "fluidd"]);
    expect(parseStatusSources("fluidd,washing,unifi")).toEqual(["fluidd", "washing", "unifi"]);
    expect(parseStatusSources("team, fluidd")).toEqual(["team", "fluidd"]);
  });

  it("drops unknown sources with a warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(parseStatusSources("fluidd, dishwasher")).toEqual(["fluidd"]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("footerConfigFor", () => {
  const env = (values: Record<string, string>): Record<string, string> => values;

  it("returns nothing for excluded modules", () => {
    expect(footerConfigFor("draw", env({ NEWS_FOOTER_DRAW: "https://x" }))).toBeUndefined();
    expect(footerConfigFor("newsticker", env({ STATUS_FOOTER_NEWSTICKER: "fluidd" }))).toBeUndefined();
    expect(footerConfigFor("kidsnews", env({ NEWS_FOOTER_KIDSNEWS: "https://x" }))).toBeUndefined();
  });

  it("resolves a plain feed", () => {
    expect(footerConfigFor("soccer", env({ NEWS_FOOTER_SOCCER: "https://x/feed" }))).toEqual({
      kind: "feed",
      url: "https://x/feed",
    });
  });

  it("status wins over the feed and takes it as idle fallthrough", () => {
    expect(
      footerConfigFor(
        "hudschool",
        env({
          STATUS_FOOTER_HUDSCHOOL: "fluidd,washing",
          NEWS_FOOTER_HUDSCHOOL: "https://x/feed",
        })
      )
    ).toEqual({ kind: "status", sources: ["fluidd", "washing"], fallbackUrl: "https://x/feed" });
  });

  it("status without a configured feed has no fallthrough", () => {
    expect(footerConfigFor("hud", env({ STATUS_FOOTER_HUD: "washing" }))).toEqual({
      kind: "status",
      sources: ["washing"],
    });
  });

  it("kids news wins over status and feed", () => {
    expect(
      footerConfigFor(
        "school",
        env({
          KIDSNEWS_FOOTER_SCHOOL: "true",
          STATUS_FOOTER_SCHOOL: "fluidd",
          NEWS_FOOTER_SCHOOL: "https://x/feed",
        })
      )
    ).toEqual({ kind: "kids" });
  });

  it("falls through to the feed when the status value has no known source", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(
      footerConfigFor("school", env({ STATUS_FOOTER_SCHOOL: "dishwasher", NEWS_FOOTER_SCHOOL: "https://x/feed" }))
    ).toEqual({ kind: "feed", url: "https://x/feed" });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
