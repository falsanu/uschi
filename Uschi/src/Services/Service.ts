import { spawn } from "child_process";
import { Service as IService } from "./ServiceInterface.js";

export class Service implements IService {
  name: string;
  command: string;
  execArgs: string[];
  pid = 0;
  running = false;
  execProcess: any;
  // Called when the child exits or fails to spawn; the ServiceManager uses
  // this to clear activeService instead of pointing at a dead process.
  onExit?: (code: number | null, signal: string | null) => void;

  constructor(name: string, command?: string, execArgs?: string[]) {
    this.name = name;
    this.command = command || "";
    this.execArgs = execArgs || [];
    console.log(`Service instantiated: ${this.name}`);
  }

  /**
   * Spawns the child and wires all lifecycle handlers. Every service must go
   * through this so a missing binary or a crashing child can never take down
   * the webserver host.
   */
  protected spawnProcess(command: string, args: string[], options: any = {}): any {
    this.execProcess = spawn(command, args, { env: process.env, ...options });

    this.execProcess.on("spawn", () => {
      this.pid = this.execProcess.pid;
      this.running = true;
      console.log(`[${this.name}] spawned, pid ${this.pid}`);
    });

    if (this.execProcess.stdout) {
      this.execProcess.stdout.on("data", (data: any) => {
        console.log(`[${this.name}] ${data}`);
      });
    }
    if (this.execProcess.stderr) {
      this.execProcess.stderr.on("data", (data: any) => {
        console.error(`[${this.name}] stderr: ${data}`);
      });
    }

    this.execProcess.on("error", (err: Error) => {
      this.running = false;
      console.error(`[${this.name}] spawn error: ${err.message}`);
      this.onExit?.(-1, String(err));
    });

    this.execProcess.on("exit", (code: number | null, signal: string | null) => {
      this.running = false;
      console.log(`[${this.name}] exit code=${code} signal=${signal}`);
      this.onExit?.(code, signal);
    });

    return this.execProcess;
  }

  public run(): boolean {
    if (!this.command) {
      console.error(`[${this.name}] has no command to run`);
      return false;
    }
    this.spawnProcess(this.command, this.execArgs);
    return true;
  }

  /** Returns true if the message was delivered; the base service cannot receive. */
  public send(_msg: any): boolean {
    console.log(`[${this.name}] cannot receive messages`);
    return false;
  }

  public kill(signal: NodeJS.Signals = "SIGTERM"): boolean {
    if (!this.execProcess || !this.execProcess.pid) {
      console.log(`[${this.name}] kill: no process to kill`);
      return false;
    }
    try {
      this.execProcess.kill(signal);
      return true;
    } catch (e) {
      console.log(`[${this.name}] kill failed:`, e);
      return false;
    }
  }
}
