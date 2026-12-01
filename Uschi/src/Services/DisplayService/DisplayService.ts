import { Service } from "../Service.js";

export class DisplayService extends Service {
  constructor() {
    super("DisplayService");
  }

  public run(module?: string): boolean {
    console.log(`Starting: ${this.name} (module: ${module ?? "hud"})`);
    // The consolidated display child. The Core decides the module:
    // respawn = switch (issue #10, Q1 of the grilling rounds).
    this.spawnProcess("node", ["../display/dist/index.js", `--module=${module ?? "hud"}`]);
    return true;
  }
}
