import { Service } from "../Service";

export class SchimpfolinoService extends Service {
  constructor() {
    super("SchimpfolinoService");
  }

  public run(): boolean {
    console.log(`Starting: ${this.name}`);
    this.spawnProcess("node", ["../Schimpfolino/dist/index.js"]);
    return true;
  }
}
