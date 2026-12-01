import { Args, Command, Flags } from "@oclif/core";
import select, { Separator } from "@inquirer/select";
import { ServiceManager } from "../../ServiceManager/ServiceManager.js";
import dotenv from "dotenv";
dotenv.config();
export default class Spawn extends Command {
  serviceManager = new ServiceManager();

  static description = "Spawns a service";

  static examples = [`$ uschi spawn hud`];

  static flags = {
    service: Flags.string({
      char: "t",
      description: "the service to spawn (skips the interactive menu)",
      required: false,
      options: ["hud", "imageslider", "screensaver", "video"],
    }),
  };

  static args = {
    service: Args.string({
      description: "the service to spawn (hud, imageslider, screensaver, video)",
      options: ["hud", "imageslider", "screensaver", "video"],
    }),
  };

  private runOnce(service: string): boolean {
    switch (service) {
      case "hud":
        this.serviceManager.runService("DisplayService", "hud");
        break;
      case "imageslider":
        this.serviceManager.runService("DisplayService", "imageslider");
        break;
      case "video":
        this.serviceManager.runService("VideoService");
        break;
      case "screensaver":
        this.serviceManager.runService("DisplayService", "screensaver");
        break;
      default:
        return false;
    }
    return true;
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(Spawn);
    this.log(`Spawning a Service (./src/commands/spawn/index.ts)`);

    // a service given as flag or arg runs directly, without the menu
    const direct = flags.service ?? args.service;
    if (direct) {
      if (!this.runOnce(direct)) {
        this.log(`Unknown service: ${direct}`);
      }
      return;
    }

    let exit = false;
    while (!exit) {
      const answer: any = await select({
        message: "Select a service",
        choices: [
          new Separator(),
          { name: "HUD", value: "hud" },
          { name: "ImageSlider", value: "imageslider" },
          { name: "Screensaver", value: "screensaver" },
          { name: "Video", value: "video" },
          { name: "exit", value: "exit" },
        ],
      });

      if (answer === "exit") {
        exit = true;
      } else {
        this.runOnce(answer);
      }
    }
  }
}
