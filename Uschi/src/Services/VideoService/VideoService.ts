import { Service } from "../Service";

export class VideoService extends Service {
  videoUrl = "";

  constructor() {
    super("VideoService");
  }

  public run(): boolean {
    console.log(`Starting: ${this.name}`);
    this.videoUrl = process.env.VIDEO_FILE || "test.mp4";
    console.log(`video file: ${this.videoUrl}`);

    this.spawnProcess("../Video/video-viewer", [
      "--led-rows=64",
      "--led-cols=64",
      "--led-chain=3",
      "--led-parallel=2",
      "--led-panel-type=FM6126A",
      "--led-no-hardware-pulse",
      "--led-no-drop-privs",
      `${this.videoUrl}`,
      "-f",
    ]);
    return true;
  }
}
