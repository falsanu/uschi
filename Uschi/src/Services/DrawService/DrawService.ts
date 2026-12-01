import { Service } from "../Service.js";

/**
 * The drawer's host-side half: spawns the display child with the draw
 * module over an IPC channel and forwards frontend messages to it.
 * The drawing itself lives in display/src/modules/draw.ts.
 */
export class DrawService extends Service {
  constructor() {
    super("DrawService");
  }

  public run(module = "draw"): boolean {
    console.log(`Starting: ${this.name} (module: ${module})`);
    // 'ipc' channel is required for send(); stdin is not used by the child.
    this.spawnProcess("node", ["../display/dist/index.js", `--module=${module}`], {
      stdio: ["ignore", "inherit", "inherit", "ipc"],
    });
    return true;
  }

  public send(msg: any): boolean {
    if (!this.execProcess?.connected) {
      console.log(`[${this.name}] IPC channel is not open, message dropped`);
      return false;
    }
    this.execProcess.send(msg);
    return true;
  }
}
