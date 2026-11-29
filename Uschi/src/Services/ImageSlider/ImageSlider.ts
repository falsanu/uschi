import { Service } from "../Service";

export class ImageSliderService extends Service {
  constructor() {
    super("ImageSlider");
  }

  public run(): boolean {
    console.log(`Starting: ${this.name}`);
    this.spawnProcess("node", ["../ImageSlider/dist/index.js"]);
    return true;
  }
}
