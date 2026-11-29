import { Service } from "../Service";

export class DrawService extends Service {
  constructor() {
    super("DrawService");
  }

  public run(): boolean {
    console.log(`Starting: ${this.name}`);
    // 'ipc' channel is required for send(); stdin is not used by the child.
    this.spawnProcess("node", ["../Draw/dist/index.js"], {
      stdio: ["ignore", "inherit", "inherit", "ipc"],
    });
    return true;
  }

  public send(msg: any): boolean {
    console.log(`[${this.name}] sending message:`, msg);
    if (!this.execProcess?.connected) {
      console.log(`[${this.name}] IPC channel is not open, message dropped`);
      return false;
    }
    this.execProcess.send(msg);
    return true;
  }
}
