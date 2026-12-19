import fs from "fs";
import path from "path";

/**
 * MicMute (#2): the "nicht zuhören" switch. While muted the mic process is
 * not running at all, so nothing is recorded or analysed. The state lives
 * in data/ (deploy-excluded) and survives restarts and deploys.
 */
export class MicMute {
  private state: boolean;

  constructor(private file: string) {
    this.state = this.read();
  }

  muted(): boolean {
    return this.state;
  }

  /** Takes effect even when the file cannot be written; then it throws. */
  set(muted: boolean): void {
    this.state = muted;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ muted }, null, 2) + "\n");
    fs.renameSync(tmp, this.file);
  }

  private read(): boolean {
    try {
      return JSON.parse(fs.readFileSync(this.file, "utf8"))?.muted === true;
    } catch {
      return false; // no file yet: listening is the default
    }
  }
}
