import axios from "axios";
import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";
import { drawTextLine } from "@uschi/shared";

/**
 * OctoPrint: 3D printer job status. The old copy had the worst bug of
 * the codebase (an unreachable printer killed the entire Hud child);
 * this port never lets connection state escape: offline shows a status
 * line and keeps retrying.
 */
export class OctoprintModule implements Module {
  readonly name = "octoprint";
  private apiUrl: string;
  private apiKey: string;
  private font: FontInstance;
  private jobStatus: any = {};
  private connected = false;
  private updater: NodeJS.Timeout | null = null;
  private statusFetcher: () => Promise<any>;

  constructor(
    apiUrl: string,
    apiKey: string,
    font: FontInstance,
    statusFetcher?: () => Promise<any>
  ) {
    this.apiUrl = apiUrl;
    this.apiKey = apiKey;
    this.font = font;
    this.statusFetcher = statusFetcher ?? (() => defaultStatusFetch(apiUrl, apiKey));
  }

  async start(): Promise<void> {
    if (!this.apiUrl || !this.apiKey) {
      console.log("[OctoPrint] not configured");
      return;
    }
    await this.checkConnection();
    await this.update();
    this.updater = setInterval(() => {
      void this.checkConnection().then(() => this.update());
    }, 15 * 1000);
  }

  stop(): void {
    if (this.updater) {
      clearInterval(this.updater);
      this.updater = null;
    }
  }

  private async checkConnection(): Promise<void> {
    try {
      const response = await fetch(`${this.apiUrl}/job`);
      this.connected = response.ok;
    } catch {
      this.connected = false;
    }
  }

  private async update(): Promise<void> {
    if (!this.connected) {
      return;
    }
    try {
      this.jobStatus = await this.statusFetcher();
    } catch (error: any) {
      console.error("[OctoPrint] update failed, keeping last data:", error?.message ?? error);
    }
  }

  draw(renderer: Renderer, area: DrawArea): void {
    renderer.font(this.font);
    renderer.fgColor(0xffffff);
    const x = area.x + 55;
    let y = area.y + 3;
    if (!this.connected) {
      drawTextLine(renderer, "OctoPrint offline", x, y, this.font, 120, false);
      return;
    }
    if (this.jobStatus.state) {
      drawTextLine(renderer, "OctoPrint Status:", x, y, this.font, 120, false);
      y += 10;
      renderer.drawText(this.jobStatus.state, x, y);
      if (this.jobStatus.job?.file?.name) {
        y += 10;
        drawTextLine(renderer, `File: ${this.jobStatus.job.file.name.substring(0, 15)}`, x, y, this.font, 120, false);
      }
      if (this.jobStatus.progress?.completion !== undefined) {
        y += 10;
        renderer.drawText(`${this.jobStatus.progress.completion.toFixed(2)} %`, x, y);
      }
    } else {
      drawTextLine(renderer, "fetching OctoPrint data", x, y, this.font, 120, false);
    }
  }
}

async function defaultStatusFetch(apiUrl: string, apiKey: string): Promise<any> {
  const response = await axios.get(`${apiUrl}/job`, { headers: { "x-api-key": apiKey } });
  return response.data;
}
