import * as fs from "fs/promises";
import * as path from "path";
import axios from "axios";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";
import { ImageToIcon } from "@uschi/shared";

/**
 * Spotify Now Playing (issue #30): the current track on the LED matrix -
 * artist and title (scrolling when long), the album cover as pixel art
 * and a progress bar that advances every second between polls. OAuth
 * refresh-token flow: client id/secret/refresh token come from the env,
 * the access token is fetched and renewed by the client, never by hand.
 * Guarded like the other fetchers (ADR-0001 / #17): a failed poll keeps
 * the last data and retries, it can never kill the display child. In a
 * rotation the module only takes a slot while a track exists - paused
 * counts, so the rotation shows the last track dimmed instead of a
 * five-second "nothing is playing" window (ADR-0006).
 */

const POLL_MS = 10 * 1000;
const COVER_SIZE = 60; // square cover, fits the ~82px content height
const LINE = 10; // line pitch for the 5x8 text font
const BAR_HEIGHT = 7;
const SCROLL_MS = 1000; // one character per second of wall clock
const TOKEN_MARGIN_MS = 60 * 1000; // renew a minute before expiry
const DIMMED = 0x808080; // half-brightness gray for the paused state
const IDLE_TEXT = "Spotify • nichts läuft";

export type Pixel = { r: number; g: number; b: number; a: number };

/** GET /v1/me/player/currently-playing; 204 (nothing playing) is null. */
export interface CurrentlyPlaying {
  is_playing?: boolean;
  progress_ms?: number;
  item?: {
    name?: string;
    duration_ms?: number;
    artists?: Array<{ name?: string }>;
    album?: { images?: Array<{ url?: string; width?: number; height?: number }> };
  };
}

/** The Spotify endpoints the module needs; injectable for tests. */
export interface SpotifyClient {
  currentlyPlaying(): Promise<CurrentlyPlaying | null>;
  cover(url: string): Promise<Buffer>;
}

export class SpotifyApiClient implements SpotifyClient {
  private accessToken: string | null = null;
  private expiresAt = 0;

  constructor(
    private clientId: string,
    private clientSecret: string,
    private refreshToken: string
  ) {}

  /** Refresh-token flow: fetch and cache the access token, renewed before it expires. */
  private async token(): Promise<string> {
    if (this.accessToken && Date.now() < this.expiresAt - TOKEN_MARGIN_MS) {
      return this.accessToken;
    }
    const response = await axios.post(
      "https://accounts.spotify.com/api/token",
      new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: this.refreshToken,
        client_id: this.clientId,
        client_secret: this.clientSecret,
      }),
      { headers: { "Content-Type": "application/x-www-form-urlencoded" } }
    );
    this.accessToken = response.data.access_token as string;
    this.expiresAt = Date.now() + (response.data.expires_in ?? 3600) * 1000;
    return this.accessToken;
  }

  /**
   * A 401 renews the token once - a revoked token must not fail the
   * poll twice in a row. Any other failure propagates to the module's
   * guard (keep last data, retry next poll).
   */
  async currentlyPlaying(): Promise<CurrentlyPlaying | null> {
    try {
      return await this.fetch();
    } catch (error: any) {
      if (error?.response?.status === 401) {
        this.accessToken = null;
        return this.fetch();
      }
      throw error;
    }
  }

  private async fetch(): Promise<CurrentlyPlaying | null> {
    const response = await axios.get(
      "https://api.spotify.com/v1/me/player/currently-playing",
      {
        headers: { Authorization: `Bearer ${await this.token()}` },
        validateStatus: (status) => (status >= 200 && status < 300) || status === 204,
      }
    );
    if (response.status === 204 || !response.data) {
      return null;
    }
    return response.data as CurrentlyPlaying;
  }

  /** Cover art CDN URLs are public; no Bearer token. */
  async cover(url: string): Promise<Buffer> {
    const response = await axios.get(url, { responseType: "arraybuffer" });
    return Buffer.from(response.data);
  }
}

/** The smallest cover that still fills COVER_SIZE, else the largest. */
export function pickCoverUrl(
  images: Array<{ url?: string; width?: number }>
): string {
  const withUrl = images.filter((image) => typeof image.url === "string");
  if (!withUrl.length) {
    return "";
  }
  const sorted = withUrl.slice().sort((a, b) => (a.width ?? 0) - (b.width ?? 0));
  return (
    (sorted.find((image) => (image.width ?? 0) >= COVER_SIZE) ?? sorted[sorted.length - 1])
      .url ?? ""
  );
}

/** One scrolling line's wall-clock state (artist and title scroll independently). */
interface ScrollState {
  frame: number;
  lastAt: number | null;
}

export interface SpotifyFonts {
  textFont: FontInstance; // 5x8: artist/title lines
  smallFont: FontInstance; // 4x6: the idle line
}

export class SpotifyModule implements Module {
  readonly name = "spotify";
  private client: SpotifyClient;
  private fonts: SpotifyFonts;
  private coverLoader: (buffer: Buffer) => Promise<Pixel[][]>;
  private cachePath: string;
  /** The last known track; null until the first poll (and after 204). */
  private track: { artist: string; title: string; durationMs: number } | null = null;
  private playing = false;
  /** progress_ms at progressAt - the bar interpolates from both. */
  private progressMs = 0;
  private progressAt = 0;
  private coverPixels: Pixel[][] = [];
  private coverUrl = "";
  private scrollState: ScrollState[] = [
    { frame: 0, lastAt: null },
    { frame: 0, lastAt: null },
  ];
  private updater: NodeJS.Timeout | null = null;

  constructor(
    client: SpotifyClient,
    fonts: SpotifyFonts,
    coverLoader?: (buffer: Buffer) => Promise<Pixel[][]>,
    cachePath?: string
  ) {
    this.client = client;
    this.fonts = fonts;
    this.coverLoader = coverLoader ?? ((buffer) => this.renderCover(buffer));
    this.cachePath =
      cachePath ?? path.resolve(import.meta.dirname, "..", "..", "data", "spotify-cover.png");
  }

  /** A track is a rotation slot (ADR-0006); paused counts, 204 does not. */
  active(): boolean {
    return this.track !== null;
  }

  async start(): Promise<void> {
    await this.poll();
    // idempotent: a second start() replaces the old interval
    if (this.updater) {
      clearInterval(this.updater);
    }
    this.updater = setInterval(() => void this.poll(), POLL_MS);
  }

  stop(): void {
    if (this.updater) {
      clearInterval(this.updater);
      this.updater = null;
    }
  }

  /**
   * A 204 (nothing playing) is data, not an error: it clears the track
   * and the module leaves the rotation. A failed poll keeps the last
   * data - including the interpolating progress bar while playing.
   */
  private async poll(): Promise<void> {
    let playing: CurrentlyPlaying | null;
    try {
      playing = await this.client.currentlyPlaying();
    } catch (error: any) {
      console.error("[Spotify] update failed, keeping last data:", error?.message ?? error);
      return;
    }
    if (!playing?.item) {
      this.track = null;
      this.playing = false;
      this.coverPixels = [];
      this.coverUrl = "";
      return;
    }
    const artists = (playing.item.artists ?? [])
      .map((artist) => artist.name)
      .filter((name): name is string => typeof name === "string");
    this.track = {
      artist: artists.length ? artists.join(", ") : "Unbekannt",
      title: playing.item.name ?? "Unbekannt",
      durationMs: playing.item.duration_ms ?? 0,
    };
    this.playing = !!playing.is_playing;
    this.progressMs = playing.progress_ms ?? 0;
    this.progressAt = Date.now();
    const url = pickCoverUrl(playing.item.album?.images ?? []);
    if (url !== this.coverUrl) {
      await this.loadCover(url);
    }
  }

  /** Loads the cover once per track; cached on disk like the fluidd thumbnail. */
  private async loadCover(url: string): Promise<void> {
    // remember the url even on failure: no retry storm against a CDN
    // hickup or a track without cover art
    this.coverUrl = url;
    this.coverPixels = [];
    if (!url) {
      return; // no cover art: text-only, never fatal
    }
    try {
      this.coverPixels = await this.coverLoader(await this.client.cover(url));
    } catch (error: any) {
      console.error("[Spotify] cover failed, continuing text-only:", error?.message ?? error);
    }
  }

  /** Cache the downloaded cover on disk and render it via ImageToIcon. */
  private async renderCover(buffer: Buffer): Promise<Pixel[][]> {
    await fs.writeFile(this.cachePath, buffer);
    const icon = new ImageToIcon({
      pathToImage: this.cachePath,
      targetWidth: COVER_SIZE,
      targetHeight: COVER_SIZE,
    });
    return (await icon.getPixelArrayAsync()) as Pixel[][];
  }

  /** progress_ms plus the wall clock since the last poll, only while playing. */
  private currentProgressMs(): number {
    if (!this.track) {
      return 0;
    }
    const elapsed = this.playing ? Date.now() - this.progressAt : 0;
    return Math.min(this.track.durationMs, this.progressMs + elapsed);
  }

  draw(renderer: Renderer, area: DrawArea): void {
    if (!this.track) {
      this.drawIdle(renderer, area);
      return;
    }
    const dimmed = !this.playing;
    const color = dimmed ? DIMMED : 0xffffff;
    renderer.font(this.fonts.textFont).fgColor(color);
    // vertically centered like fluidd: the whole block sits in the
    // middle of the content area instead of pinned to its top
    const textHeight = LINE + LINE + BAR_HEIGHT;
    const contentHeight = this.coverPixels.length ? Math.max(COVER_SIZE, textHeight) : textHeight;
    const offsetY = area.y + Math.max(0, Math.floor((area.height - contentHeight) / 2));

    if (this.coverPixels.length) {
      this.drawCover(renderer, area.x, offsetY, dimmed);
      renderer.fgColor(color);
    }
    const indent = this.coverPixels.length ? COVER_SIZE + 4 : 0;
    const x = area.x + indent;
    const maxWidth = area.width - indent;
    let y = offsetY;

    this.drawScrolling(renderer, this.track.artist, x, y, maxWidth, this.scrollState[0]);
    y += LINE;
    this.drawScrolling(renderer, this.track.title, x, y, maxWidth, this.scrollState[1]);
    y += LINE;
    this.drawProgressBar(renderer, x, y, maxWidth);
  }

  /** The dezent idle line, centered in small font - never a blank panel. */
  private drawIdle(renderer: Renderer, area: DrawArea): void {
    const font = this.fonts.smallFont;
    renderer.font(font).fgColor(0xffffff);
    const x = area.x + Math.max(0, Math.floor((area.width - font.stringWidth(IDLE_TEXT)) / 2));
    const y = area.y + Math.max(0, Math.floor((area.height - font.height()) / 2));
    renderer.drawText(IDLE_TEXT, x, y);
  }

  /** The cover pixels; paused draws them at half brightness. */
  private drawCover(renderer: Renderer, x: number, y: number, dimmed: boolean): void {
    for (let cx = 0; cx < this.coverPixels.length && cx < COVER_SIZE; cx++) {
      const column = this.coverPixels[cx];
      for (let cy = 0; cy < column.length && cy < COVER_SIZE; cy++) {
        const pixel = column[cy];
        if (pixel.a < 128) {
          continue;
        }
        const half = (value: number) => (dimmed ? value >> 1 : value);
        renderer
          .fgColor((half(pixel.r) << 16) | (half(pixel.g) << 8) | half(pixel.b))
          .setPixel(x + cx, y + cy);
      }
    }
  }

  /** Outline bar, filled left to right with the interpolated progress. */
  private drawProgressBar(renderer: Renderer, x: number, y: number, maxWidth: number): void {
    renderer.drawRect(x, y, maxWidth, BAR_HEIGHT);
    const duration = this.track?.durationMs ?? 0;
    const ratio = duration > 0 ? this.currentProgressMs() / duration : 0;
    const filled = Math.round((maxWidth - 2) * Math.min(1, Math.max(0, ratio)));
    for (let px = 1; px <= filled; px++) {
      for (let py = 1; py < BAR_HEIGHT - 1; py++) {
        renderer.setPixel(x + px, y + py);
      }
    }
  }

  /** Static when it fits, a wall-clock ticker (one char per second) when not. */
  private drawScrolling(
    renderer: Renderer,
    text: string,
    x: number,
    y: number,
    maxWidth: number,
    state: ScrollState
  ): void {
    const font = this.fonts.textFont;
    if (font.stringWidth(text) <= maxWidth) {
      renderer.drawText(text, x, y);
      return;
    }
    // one char per second of wall clock, independent of the frame rate
    const now = Date.now();
    if (state.lastAt === null) {
      state.lastAt = now;
    } else if (now - state.lastAt >= SCROLL_MS) {
      state.frame++;
      state.lastAt = now;
    }
    const pos = state.frame % (text.length + 8); // 8 blank chars as gap
    let visible = "";
    for (const ch of text.slice(pos)) {
      if (font.stringWidth(visible + ch) > maxWidth) {
        break;
      }
      visible += ch;
    }
    renderer.drawText(visible, x, y);
  }
}
