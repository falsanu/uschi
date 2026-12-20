import { spawn, ChildProcess } from "child_process";

/**
 * VoiceChild (#2): the host's supervisor for the mic process
 * (`uschi-cli voice`). The mic loop lives in its own process so a hanging
 * arecord or a crashing wake-word helper can never take the webserver
 * down (#14), and it never touches the display child (ADR-0008).
 * An unexpected exit respawns it after a growing delay (5 s .. 5 min).
 */

const MIN_DELAY_MS = 5_000;
const MAX_DELAY_MS = 300_000;
/** a mic process that ignores SIGTERM this long gets SIGKILL */
const KILL_AFTER_MS = 2_000;

export type Spawner = (command: string, args: string[]) => ChildProcess;

export class VoiceChild {
  private child: ChildProcess | null = null;
  private stopped = false;
  /** stop() was called for the current child */
  private stopping = false;
  private delay = MIN_DELAY_MS;
  private timer: NodeJS.Timeout | null = null;
  private startedAt = 0;

  constructor(
    private command: string = process.execPath,
    private args: string[] = [process.argv[1], "voice"],
    private spawner: Spawner = (command, args) =>
      spawn(command, args, { env: process.env, stdio: ["ignore", "inherit", "inherit"] })
  ) {}

  running(): boolean {
    return this.child !== null;
  }

  start(): void {
    this.stopped = false;
    if (this.child) {
      return; // still shutting down after stop(): its exit handler restarts it
    }
    this.stopping = false;
    console.log("[voice] starting the mic process");
    this.startedAt = Date.now();
    const child = this.spawner(this.command, this.args);
    this.child = child;
    child.on("error", (error) => console.error("[voice] mic process failed to spawn:", error.message));
    child.on("exit", (code, signal) => {
      this.child = null;
      if (this.stopped) {
        return;
      }
      if (this.stopping) {
        this.start(); // stopped and started again before it was gone
        return;
      }
      // a process that ran a while earns a fresh, short delay
      if (Date.now() - this.startedAt > MAX_DELAY_MS) {
        this.delay = MIN_DELAY_MS;
      }
      console.error(`[voice] mic process exited (code=${code} signal=${signal}), respawn in ${this.delay / 1000} s`);
      this.timer = setTimeout(() => {
        this.timer = null;
        this.start();
      }, this.delay);
      this.delay = Math.min(this.delay * 2, MAX_DELAY_MS);
    });
  }

  /** Push-to-talk on the Pi: the mic process records one utterance now. */
  listen(): boolean {
    if (!this.child?.pid) {
      return false;
    }
    try {
      return this.child.kill("SIGUSR1");
    } catch {
      return false;
    }
  }

  stop(): void {
    this.stopped = true;
    this.stopping = this.child !== null;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const child = this.child;
    if (!child) {
      return;
    }
    // only ever through the handle of our own child, never by pid
    const force = setTimeout(() => {
      console.error("[voice] mic process does not end, killing it");
      child.kill("SIGKILL");
    }, KILL_AFTER_MS);
    child.once("exit", () => clearTimeout(force));
    child.kill("SIGTERM");
  }
}
