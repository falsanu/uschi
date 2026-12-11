import { Service } from "../Services/ServiceInterface.js";
import { VideoService } from "../Services/VideoService/VideoService.js";
import { DisplayService } from "../Services/DisplayService/DisplayService.js";

/**
 * A service whose child switches modules in-process: the display child
 * (ADR-0008). Its unexpected death is also the only one the manager
 * respawns - video stays dead until the next start, like before.
 */
export interface SwitchableService extends Service {
  switchModule(module: string): boolean;
}

function isSwitchable(service: Service): service is SwitchableService {
  return typeof (service as SwitchableService).switchModule === "function";
}

/** A crashed display child waits this long before the respawn, so a child
 * dying at boot cannot turn into a hot spawn loop. */
const RESPAWN_DELAY_MS = 2000;

export class ServiceManager {
  activeService: Service | null;
  activeModule: string | undefined;
  /**
   * Where a one-shot video returns to when it ends or is stopped (#75):
   * the service/module that ran before it. Cleared by any other switch.
   */
  returnTo: { service: string; module?: string } | null = null;
  services: Array<Service> = [];
  private respawnTimer: NodeJS.Timeout | null = null;

  constructor(services?: Array<Service>) {
    this.activeService = null;
    // think about iterating over ServicesFolder (later perhaps Plugins-Foleder)
    // for now we just instantiate the services we know (tests inject fakes)
    this.services = services ?? [new VideoService(), new DisplayService()];
  }

  private pickService(service: string): Service | undefined {
    return this.services.find((e) => e.name === service);
  }

  /**
   * Switch to a service. The display child switches its module in-process
   * over the IPC channel (ADR-0008) - no kill, no respawn, the panel
   * never goes dark. Everything else (video, a fresh display start after
   * off or a crash) kills the active child and waits for its exit before
   * spawning the next one, so two children never hold the matrix at once.
   * Re-requesting the active service with the same module is a no-op.
   */
  public async runService(
    service: string,
    module?: string,
    options: { returnAfter?: boolean } = {}
  ): Promise<boolean> {
    if (!options.returnAfter) {
      this.returnTo = null; // a normal switch: nothing to return to
    }
    const nextService = this.pickService(service);

    if (!nextService) {
      console.log(`Service not found - ${service}`);
      return false;
    }

    if (this.activeService === nextService) {
      if (this.activeModule === module) {
        console.log(`Service ${service} is already active`);
        return true;
      }
      if (module !== undefined && isSwitchable(nextService) && nextService.switchModule(module)) {
        this.activeModule = module;
        return true;
      }
      // fall through: a closed IPC channel (child dying) is healed by a
      // respawn with the requested module
    }

    if (this.activeService) {
      const previous = this.activeService;
      if (options.returnAfter && previous !== nextService) {
        this.returnTo = { service: previous.name, module: this.activeModule };
      }
      // unregister before the kill: the exit handler must see the kill
      // was deliberate and must not respawn the child
      this.activeService = null;
      previous.kill();
      await this.waitForExit(previous);
    }

    this.clearRespawnTimer();
    // Clear activeService when the child dies, so a failed spawn can never
    // leave a dead process registered as active. An unexpected death of
    // the switchable display child respawns it (ADR-0008, crash net #2).
    nextService.onExit = (code: number | null, signal: string | null) => {
      if (this.activeService !== nextService) {
        return; // a deliberate kill unregistered us before dying
      }
      this.activeService = null;
      if (this.returnTo && !isSwitchable(nextService)) {
        // a one-shot video ended (or failed): back to what ran before
        const back = this.returnTo;
        this.returnTo = null;
        console.log(`[${nextService.name}] ended, returning to ${back.service}:${back.module ?? ""}`);
        void this.runService(back.service, back.module);
        return;
      }
      if (isSwitchable(nextService)) {
        console.log(
          `[${nextService.name}] died unexpectedly (code=${code} signal=${signal}), respawning in ${RESPAWN_DELAY_MS}ms`
        );
        this.respawnTimer = setTimeout(() => {
          this.respawnTimer = null;
          if (this.activeService) {
            return; // another service took over while we waited
          }
          void this.runService(nextService.name, this.activeModule);
        }, RESPAWN_DELAY_MS);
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
   * the matrix. Chains onto the service's persistent exit handler instead
   * of replacing it.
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
      const persistent = service.onExit;
      service.onExit = (code: number | null, signal: string | null) => {
        persistent?.(code, signal);
        finish();
      };
    });
  }

  /** Stops a one-shot video: back to the previous module, or off. */
  public async stopVideo(): Promise<void> {
    const back = this.returnTo;
    if (back) {
      await this.runService(back.service, back.module);
    } else if (this.activeService?.name === "VideoService") {
      this.stopAll();
    }
  }

  public stopAll(): void {
    this.returnTo = null;
    this.clearRespawnTimer();
    const service = this.activeService;
    if (service) {
      console.log("Stop active Service");
      // unregister before the kill: `off` is deliberate, no respawn
      this.activeService = null;
      this.activeModule = undefined;
      service.kill();
    }
  }

  private clearRespawnTimer(): void {
    if (this.respawnTimer) {
      clearTimeout(this.respawnTimer);
      this.respawnTimer = null;
    }
  }
}
