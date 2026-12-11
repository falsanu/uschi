/**
 * Nextcloud videos (#75): one fixed folder of a dedicated read-only user.
 * The webserver lists it (WebDAV PROPFIND), proxies previews and streams
 * with the app password, so the password never reaches a URL, the
 * video-viewer's argv or a client.
 */

export interface NextcloudConfig {
  baseUrl: string;
  user: string;
  password: string;
  folder: string;
}

export interface NextcloudVideo {
  name: string;
  fileId: string;
  size: number;
  type: string;
}

export function nextcloudConfig(env: NodeJS.ProcessEnv = process.env): NextcloudConfig | null {
  const { NEXTCLOUD_URL, NEXTCLOUD_USER, NEXTCLOUD_APP_PASSWORD } = env;
  if (!NEXTCLOUD_URL || !NEXTCLOUD_USER || !NEXTCLOUD_APP_PASSWORD) return null;
  return {
    baseUrl: NEXTCLOUD_URL.replace(/\/+$/, ""),
    user: NEXTCLOUD_USER,
    password: NEXTCLOUD_APP_PASSWORD,
    folder: (env.NEXTCLOUD_VIDEO_FOLDER ?? "Videos").replace(/^\/+|\/+$/g, ""),
  };
}

export function authHeader(config: NextcloudConfig): string {
  return `Basic ${Buffer.from(`${config.user}:${config.password}`).toString("base64")}`;
}

const enc = (segment: string) => encodeURIComponent(segment);

export function folderUrl(config: NextcloudConfig): string {
  const folder = config.folder.split("/").filter(Boolean).map(enc).join("/");
  return `${config.baseUrl}/remote.php/dav/files/${enc(config.user)}/${folder ? `${folder}/` : ""}`;
}

/** A plain file name of the folder: no path, no traversal. */
export function isPlainName(name: unknown): name is string {
  return typeof name === "string" && name.length > 0 && !/[/\\]/.test(name) && name !== "." && name !== "..";
}

export function fileUrl(config: NextcloudConfig, name: string): string {
  return `${folderUrl(config)}${enc(name)}`;
}

export function previewUrl(config: NextcloudConfig, fileId: string): string {
  return `${config.baseUrl}/index.php/core/preview?fileId=${enc(fileId)}&x=192&y=128&a=1&forceIcon=0`;
}

export const PROPFIND_BODY = `<?xml version="1.0"?>
<d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns">
  <d:prop><d:getcontenttype/><d:getcontentlength/><d:resourcetype/><oc:fileid/></d:prop>
</d:propfind>`;

const tag = (block: string, name: string): string | undefined =>
  block.match(new RegExp(`<[a-z]+:${name}[^>]*>([^<]*)</[a-z]+:${name}>`, "i"))?.[1];

const VIDEO = /^(video\/|image\/gif$|application\/(vnd\.apple\.mpegurl|x-mpegurl)$)/;

/** The videos of a depth-1 PROPFIND answer, sorted by name. */
export function parsePropfind(xml: string): NextcloudVideo[] {
  const videos: NextcloudVideo[] = [];
  for (const block of xml.split(/<[a-z]+:response[\s>]/i).slice(1)) {
    if (/<[a-z]+:collection\s*\/>/i.test(block)) continue; // the folder itself, subfolders
    const href = tag(block, "href");
    const type = tag(block, "getcontenttype") ?? "";
    const fileId = tag(block, "fileid");
    if (!href || !fileId || !VIDEO.test(type)) continue;
    const name = decodeURIComponent(href.replace(/\/+$/, "").split("/").pop() ?? "");
    // hidden files: e.g. the transcoder's ".<name>.part.mp4" in progress
    if (!isPlainName(name) || name.startsWith(".")) continue;
    videos.push({ name, fileId, size: Number(tag(block, "getcontentlength") ?? 0), type });
  }
  return videos.sort((a, b) => a.name.localeCompare(b.name, "de"));
}

/** The folder's "uschi" subfolder holds 192x128 copies (deploy/nextcloud). */
export function preparedName(name: string): string {
  return `${name.replace(/\.[^.]+$/, "")}.mp4`;
}

export function preparedUrl(config: NextcloudConfig, name: string): string {
  return `${folderUrl(config)}uschi/${enc(preparedName(name))}`;
}
