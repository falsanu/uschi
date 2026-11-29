import { ImageSliderService } from "../Services/ImageSlider/ImageSlider";
import { ScreenSaverService } from "../Services/ScreenSaverService/ScreenSaverService";
import { Service } from "../Services/ServiceInterface";
import { VideoService } from "../Services/VideoService/VideoService";
import { SchimpfolinoService } from "../Services/SchimpfolinoService/SchimpfolinoService";
import { DrawService } from "../Services/DrawService/DrawService";
import { DisplayService } from "../Services/DisplayService/DisplayService";

export class ServiceManager {
  activeService: Service | null;
  activeModule: string | undefined;
  services: Array<Service> = [];

  constructor() {
    this.activeService = null;
    this.registerServices();
  }

  private registerServices() {
    // think about iterating over ServicesFolder (later perhaps Plugins-Foleder)
    // for now we just instantiate the services we know

    const videoService = new VideoService();
    this.services.push(videoService);

    const imageSliderService = new ImageSliderService();
    this.services.push(imageSliderService);

    const screenSaverService = new ScreenSaverService();
    this.services.push(screenSaverService);

    const schimpfolinoService = new SchimpfolinoService();
    this.services.push(schimpfolinoService);

    const drawService = new DrawService();
    this.services.push(drawService);


    const displayService = new DisplayService();
    this.services.push(displayService);
  }

  private pickService(service: string): Service | undefined {
    return this.services.find((e) => e.name === service);
  }

  /**
   * Switch to a service. Kills the active one and waits for its exit before
   * spawning the next, so two children never hold the matrix at once.
   * Re-requesting the active service is a no-op.
   */
  public async runService(service: string, module?: string): Promise<boolean> {
    const nextService = this.pickService(service);

    if (!nextService) {
      console.log(`Service not found - ${service}`);
      return false;
    }

    if (this.activeService === nextService && this.activeModule === module) {
      console.log(`Service ${service} is already active`);
      return true;
    }

    if (this.activeService) {
      const previous = this.activeService;
      previous.kill();
      await this.waitForExit(previous);
    }

    // Clear activeService when the child dies, so a failed spawn can never
    // leave a dead process registered as active.
    nextService.onExit = () => {
      if (this.activeService === nextService) {
        this.activeService = null;
      }
    };

    nextService.run(module);
    this.activeService = nextService;
    this.activeModule = module;

    return true;
  }

  /**
   * Waits for a killed service's child to exit. Escalates to SIGKILL if the
   * child ignores SIGTERM, so a stuck child can never keep two processes on
   * the matrix.
   */
  private waitForExit(service: Service, timeoutMs = 3000): Promise<void> {
    return new Promise((resolve) => {
      if (!service.running) {
        resolve();
        return;
      }
      let killTimer: NodeJS.Timeout | undefined;
      const finish = () => {
        clearTimeout(timer);
        if (killTimer) clearTimeout(killTimer);
        resolve();
      };
      const timer = setTimeout(() => {
        console.log(`[${service.name}] did not exit within ${timeoutMs}ms, escalating to SIGKILL`);
        service.kill("SIGKILL");
        killTimer = setTimeout(finish, 1000);
      }, timeoutMs);
      service.onExit = () => finish();
    });
  }

  public stopAll(): void {
    if (this.activeService) {
      console.log("Stop active Service");
      this.activeService.kill();
      this.activeService = null;
      this.activeModule = undefined;
    }
  }
}
