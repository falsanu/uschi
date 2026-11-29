import { Service } from "../Service";

export class GuiService extends Service {
  constructor() {
    super("GuiService");
  }

  public run(): boolean {
    console.log(`Starting: ${this.name}`);
    this.spawnProcess("node", ["../GUI/dist/index.js"]);
    return true;
  }
}
