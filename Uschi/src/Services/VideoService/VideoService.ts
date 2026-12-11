import { Service } from "../Service.js";
import { fromModuleToken } from "./videolink.js";

export class VideoService extends Service {
  videoUrl = "";

  constructor() {
    super("VideoService");
  }

  /** The matrix options every playback shares. */
  private matrixArgs(): string[] {
    // Full brightness (100) exceeds the bench power supply: the panel sags
    // and flickers heavily on bright frames. 40 is visually fine indoors;
    // the other services run at 20. Revisit with the dedicated LED supply.
    const brightness = process.env.LED_BRIGHTNESS || "40";
    console.log(`brightness: ${brightness}`);
    return [
      "--led-rows=64",
      "--led-cols=64",
      "--led-chain=3",
      "--led-parallel=2",
      "--led-panel-type=FM6126A",
      // hardware pulsing unless LED_HARDWARE_PULSE=0 (ADR-0011)
      ...(process.env.LED_HARDWARE_PULSE === "0" ? ["--led-no-hardware-pulse"] : []),
      // no --led-no-drop-privs: after the hardware init the viewer drops
      // root and decodes web videos (#75) as the unprivileged daemon user
      // Same GPIO slowdown the Node services use (gpioSlowdown: 4).
      // The C++ default of 1 flickers badly on a Pi 4.
      "--led-slowdown-gpio=4",
      `--led-brightness=${brightness}`,
    ];
  }

  /**
   * Without a module: the prepared VIDEO_FILE, looped. With a link token
   * (`url:<link>`, see videolink.ts): that video streamed once, letterboxed;
   * then the child exits and the ServiceManager returns to the module
   * that ran before (#75).
   */
  public run(module?: string): boolean {
    console.log(`Starting: ${this.name}`);
    const link = fromModuleToken(module);
    if (link) {
      console.log(`video link: ${link}`);
      // two decode threads: the matrix refresh thread owns one core, and a
      // web video is decoded at its full resolution before scaling
      this.spawnProcess("../Video/video-viewer", [...this.matrixArgs(), "-T", "2", link]);
      return true;
    }

    this.videoUrl = process.env.VIDEO_FILE || "test.mp4";
    console.log(`video file: ${this.videoUrl}`);
    this.spawnProcess("../Video/video-viewer", [...this.matrixArgs(), `${this.videoUrl}`, "-f"]);
    return true;
  }
}
