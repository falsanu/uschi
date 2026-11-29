import { Service } from "../Service";

export class HudService extends Service {
  constructor() {
    super("HudService");
  }

  public run(): boolean {
    console.log(`Starting: ${this.name}`);
    this.spawnProcess("node", ["../Hud/dist/index.js"]);
    return true;
  }
}
