/**
 * Video links (#75): a pasted http(s) link plays on the matrix through the
 * existing video-viewer (FFmpeg opens https, HLS, MP4, WebM, GIF itself).
 * The link travels through the ServiceManager as the module token
 * `url:<link>`, so re-posting the playing link stays a no-op.
 */

const TOKEN_PREFIX = "url:";

/** Normalizes a pasted link; null unless it is a plain http(s) URL. */
export function parseVideoUrl(input: unknown): string | null {
  if (typeof input !== "string") return null;
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (!url.hostname) return null;
  return url.toString();
}

export function toModuleToken(url: string): string {
  return `${TOKEN_PREFIX}${url}`;
}

export function fromModuleToken(token: string | undefined): string | null {
  if (!token?.startsWith(TOKEN_PREFIX)) return null;
  return parseVideoUrl(token.slice(TOKEN_PREFIX.length));
}

const VIDEO_TYPES = [
  /^video\//,
  /^image\/gif$/,
  /^application\/(vnd\.apple\.mpegurl|x-mpegurl)$/,
];
const VIDEO_EXTENSIONS = /\.(mp4|m4v|mov|webm|mkv|gif|m3u8)$/i;

/** True if a response with this content type (and URL) can be a video. */
export function looksLikeVideo(contentType: string | null, url: string): boolean {
  const type = (contentType ?? "").split(";")[0].trim().toLowerCase();
  if (VIDEO_TYPES.some((re) => re.test(type))) return true;
  // generic types: trust a known file extension (e.g. S3, some CDNs)
  if (type === "" || type === "application/octet-stream" || type === "binary/octet-stream") {
    return VIDEO_EXTENSIONS.test(new URL(url).pathname);
  }
  return false;
}

export type ProbeResult = { ok: true } | { ok: false; error: string };

/**
 * Checks the link before the panel switches: a webpage (YouTube, Vimeo,
 * a news site) answers text/html and is rejected at once. HEAD first; some
 * servers refuse HEAD, so a one-byte ranged GET is the fallback.
 */
export async function probeVideoUrl(
  url: string,
  fetchFn: typeof fetch = fetch,
  timeoutMs = 8000
): Promise<ProbeResult> {
  const attempt = async (init: RequestInit) => {
    const res = await fetchFn(url, { redirect: "follow", signal: AbortSignal.timeout(timeoutMs), ...init });
    void res.body?.cancel();
    return res;
  };
  let res: Response;
  try {
    res = await attempt({ method: "HEAD" });
    if (!res.ok) res = await attempt({ method: "GET", headers: { Range: "bytes=0-0" } });
  } catch {
    return { ok: false, error: "Link nicht erreichbar" };
  }
  if (!res.ok) return { ok: false, error: `Link antwortet mit ${res.status}` };
  if (!looksLikeVideo(res.headers.get("content-type"), res.url || url)) {
    return { ok: false, error: "Das ist kein Video-Link" };
  }
  return { ok: true };
}

/** The last played links, newest first, without duplicates. */
export function pushRecent(recent: string[], url: string, max = 5): string[] {
  return [url, ...recent.filter((u) => u !== url)].slice(0, max);
}
