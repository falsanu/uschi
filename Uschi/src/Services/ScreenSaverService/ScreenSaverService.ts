import { Service } from "../Service";

export class ScreenSaverService extends Service {
  constructor() {
    super("ScreenSaverService");
  }

  public run(): boolean {
    console.log(`Starting: ${this.name}`);
    this.spawnProcess("node", ["../ScreenSaver/dist/index.js"]);
    return true;
  }
}
