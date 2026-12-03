import { Service } from "../Service.js";

/**
 * The one display child (ADR-0008): spawned once with an IPC channel, it
 * hosts every module; a module switch travels as a {type:"switch"} IPC
 * message instead of a kill+respawn. `off` kills the child (the only
 * deliberate kill besides a video switch); the ServiceManager respawns
 * it after a crash and on the next start after off. The initial module
 * argument only matters for a fresh spawn.
 */
export class DisplayService extends Service {
  constructor() {
    super("DisplayService");
  }

  public run(module?: string): boolean {
    console.log(`Starting: ${this.name} (module: ${module ?? "hud"})`);
    // the IPC channel is always on: module switches and draw messages
    // need it, whatever the initial module is
    this.spawnProcess("node", ["../display/dist/index.js", `--module=${module ?? "hud"}`], {
      stdio: ["ignore", "inherit", "inherit", "ipc"],
    });
    return true;
  }

  /**
   * In-process module switch (ADR-0008): {type:"switch", module} to the
   * running child. Returns false when the IPC channel is closed - the
   * ServiceManager then heals with a respawn.
   */
  public switchModule(module: string): boolean {
    console.log(`[${this.name}] switching module to ${module}`);
    return this.send({ type: "switch", module });
  }

  /** Returns true if the message was delivered over the IPC channel. */
  public send(msg: any): boolean {
    if (!this.execProcess?.connected) {
      console.log(`[${this.name}] IPC channel is not open, message dropped`);
      return false;
    }
    this.execProcess.send(msg);
    return true;
  }
}
