import { describe, expect, it } from "vitest";
import {
  fileUrl,
  folderUrl,
  isPlainName,
  nextcloudConfig,
  parsePropfind,
} from "../../src/Services/VideoService/nextcloud.js";

const config = nextcloudConfig({
  NEXTCLOUD_URL: "https://cloud.example/",
  NEXTCLOUD_USER: "uschi",
  NEXTCLOUD_APP_PASSWORD: "secret",
  NEXTCLOUD_VIDEO_FOLDER: "/Shared Videos/",
})!;

describe("nextcloud config and urls", () => {
  it("is null without credentials", () => {
    expect(nextcloudConfig({ NEXTCLOUD_URL: "https://x" })).toBeNull();
  });
  it("builds encoded WebDAV urls", () => {
    expect(folderUrl(config)).toBe("https://cloud.example/remote.php/dav/files/uschi/Shared%20Videos/");
    expect(fileUrl(config, "Urlaub #1.mp4")).toBe(
      "https://cloud.example/remote.php/dav/files/uschi/Shared%20Videos/Urlaub%20%231.mp4"
    );
  });
  it.each(["a.mp4", "Ä ö.webm"])("accepts %s", (n) => expect(isPlainName(n)).toBe(true));
  it.each(["", "..", "../x.mp4", "a/b.mp4", "a\\b", 3])("rejects %s", (n) => expect(isPlainName(n)).toBe(false));
});

describe("parsePropfind", () => {
  const entry = (href: string, type: string, id: string, collection = false) => `
  <d:response><d:href>${href}</d:href><d:propstat><d:prop>
    <d:getcontenttype>${type}</d:getcontenttype><d:getcontentlength>42</d:getcontentlength>
    <d:resourcetype>${collection ? "<d:collection/>" : ""}</d:resourcetype><oc:fileid>${id}</oc:fileid>
  </d:prop></d:propstat></d:response>`;
  const xml = `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns">
    ${entry("/remote.php/dav/files/uschi/Videos/", "", "1", true)}
    ${entry("/remote.php/dav/files/uschi/Videos/Zebra.mp4", "video/mp4", "12")}
    ${entry("/remote.php/dav/files/uschi/Videos/Unterordner/", "", "13", true)}
    ${entry("/remote.php/dav/files/uschi/Videos/notes.txt", "text/plain", "14")}
    ${entry("/remote.php/dav/files/uschi/Videos/.Zebra.part.mp4", "video/mp4", "16")}
    ${entry("/remote.php/dav/files/uschi/Videos/Affe%20tanzt.gif", "image/gif", "15")}
  </d:multistatus>`;

  it("lists only videos, decoded and sorted, without folders", () => {
    expect(parsePropfind(xml)).toEqual([
      { name: "Affe tanzt.gif", fileId: "15", size: 42, type: "image/gif" },
      { name: "Zebra.mp4", fileId: "12", size: 42, type: "video/mp4" },
    ]);
  });
});

describe("prepared copies", () => {
  it("point into the uschi subfolder as mp4", async () => {
    const { preparedUrl } = await import("../../src/Services/VideoService/nextcloud.js");
    expect(preparedUrl(config, "Tauchgang 1.m4v")).toBe(
      "https://cloud.example/remote.php/dav/files/uschi/Shared%20Videos/uschi/Tauchgang%201.mp4"
    );
  });
});
