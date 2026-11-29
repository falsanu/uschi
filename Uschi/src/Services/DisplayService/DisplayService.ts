import { Service } from "../Service";

export class DisplayService extends Service {
  constructor() {
    super("DisplayService");
  }

  public run(): boolean {
    console.log(`Starting: ${this.name}`);
    // The consolidated display child; the module is set per request as
    // more modules are ported (Step 4). Respawning = module switching.
    this.spawnProcess("node", ["../display/dist/index.js", "--module=school"]);
    return true;
  }
}
