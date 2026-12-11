import { Service } from "../Service.js";

export class VideoService extends Service {
  videoUrl = "";

  constructor() {
    super("VideoService");
  }

  public run(): boolean {
    console.log(`Starting: ${this.name}`);
    this.videoUrl = process.env.VIDEO_FILE || "test.mp4";
    console.log(`video file: ${this.videoUrl}`);
    // Full brightness (100) exceeds the bench power supply: the panel sags
    // and flickers heavily on bright frames. 40 is visually fine indoors;
    // the other services run at 20. Revisit with the dedicated LED supply.
    const brightness = process.env.LED_BRIGHTNESS || "40";
    console.log(`brightness: ${brightness}`);

    this.spawnProcess("../Video/video-viewer", [
      "--led-rows=64",
      "--led-cols=64",
      "--led-chain=3",
      "--led-parallel=2",
      "--led-panel-type=FM6126A",
      // hardware pulsing only with LED_HARDWARE_PULSE=1 (root, audio off)
      ...(process.env.LED_HARDWARE_PULSE === "1" ? [] : ["--led-no-hardware-pulse"]),
      "--led-no-drop-privs",
      // Same GPIO slowdown the Node services use (gpioSlowdown: 4).
      // The C++ default of 1 flickers badly on a Pi 4.
      "--led-slowdown-gpio=4",
      `--led-brightness=${brightness}`,
      `${this.videoUrl}`,
      "-f",
    ]);
    return true;
  }
}
