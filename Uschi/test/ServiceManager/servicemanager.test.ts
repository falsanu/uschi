import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ServiceManager } from "../../src/ServiceManager/ServiceManager.js";
import type { Service } from "../../src/Services/ServiceInterface.js";

/**
 * ServiceManager tests for the one-process display (ADR-0008): a module
 * switch on the display child travels over the IPC channel instead of a
 * kill+respawn, `off` kills the child, and an unexpected death (kill -9)
 * triggers the supervisor respawn. Video keeps the old kill+wait+spawn
 * behavior and stays dead after a crash.
 */

function fakeService(
  name: string,
  options: { switchable?: boolean; switchFails?: boolean } = {}
): Service & {
  spawnedModules: (string | undefined)[];
  switched: string[];
  kills: string[];
  sent: any[];
  crash(): void;
} {
  const service: any = {
    name,
    running: false,
    spawnedModules: [] as (string | undefined)[],
    switched: [] as string[],
    sent: [] as any[],
    kills: [] as string[],
    onExit: undefined,
    switchFails: options.switchFails ?? false,
    run(module?: string) {
      this.spawnedModules.push(module);
      this.running = true;
      return true;
    },
    send(msg: any) {
      this.sent.push(msg);
      return true;
    },
    kill(signal: NodeJS.Signals = "SIGTERM") {
      this.kills.push(signal);
      const wasRunning = this.running;
      this.running = false;
      // the persistent exit handler fires exactly like the real exit
      // event: after the kill, with the handler wired at spawn time
      if (wasRunning) {
        this.onExit?.(0, signal);
      }
      return true;
    },
    /** Simulates an unexpected death from outside (kill -9). */
    crash() {
      this.running = false;
      this.onExit?.(null, "SIGKILL");
    },
  };
  if (options.switchable) {
    service.switchModule = function (module: string) {
      if (this.switchFails) {
        return false;
      }
      this.switched.push(module);
      return true;
    };
  }
  return service;
}

function makeManager() {
  const video = fakeService("VideoService");
  const display = fakeService("DisplayService", { switchable: true });
  const manager = new ServiceManager([video, display]);
  return { video, display, manager };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ServiceManager display switching (ADR-0008)", () => {
  it("switches the module over IPC instead of killing and respawning", async () => {
    const { display, manager } = makeManager();

    expect(await manager.runService("DisplayService", "hud")).toBe(true);
    expect(display.spawnedModules).toEqual(["hud"]);

    expect(await manager.runService("DisplayService", "soccer")).toBe(true);
    expect(display.switched).toEqual(["soccer"]);
    expect(display.spawnedModules).toEqual(["hud"]); // no respawn
    expect(display.kills).toEqual([]); // no kill
    expect(manager.activeService).toBe(display);
    expect(manager.activeModule).toBe("soccer");
  });

  it("re-requesting the active module is a no-op", async () => {
    const { display, manager } = makeManager();
    await manager.runService("DisplayService", "hud");
    await manager.runService("DisplayService", "hud");

    expect(display.switched).toEqual([]);
    expect(display.spawnedModules).toEqual(["hud"]);
  });

  it("delivers frontend messages to the running display child", async () => {
    const { display, manager } = makeManager();
    await manager.runService("DisplayService", "draw");

    expect(manager.activeService?.send({ type: "message", data: "hi" })).toBe(true);
    expect(display.sent).toEqual([{ type: "message", data: "hi" }]);
  });

  it("heals a closed IPC channel with a respawn", async () => {
    const { display, manager } = makeManager();
    await manager.runService("DisplayService", "hud");
    display.switchFails = true; // child dying: the channel is gone

    expect(await manager.runService("DisplayService", "weather")).toBe(true);
    expect(display.kills).toEqual(["SIGTERM"]);
    expect(display.spawnedModules).toEqual(["hud", "weather"]);
    expect(manager.activeModule).toBe("weather");
  });

  it("rejects unknown services", async () => {
    const { manager } = makeManager();
    expect(await manager.runService("NopeService")).toBe(false);
  });
});

describe("ServiceManager off and respawn", () => {
  it("off kills the display child; the next start spawns it again", async () => {
    const { display, manager } = makeManager();
    await manager.runService("DisplayService", "hud");

    manager.stopAll();
    expect(display.kills).toEqual(["SIGTERM"]);
    expect(manager.activeService).toBeNull();

    // no respawn fires for the deliberate off
    await vi.advanceTimersByTimeAsync(10_000);
    expect(display.spawnedModules).toEqual(["hud"]);

    expect(await manager.runService("DisplayService", "draw")).toBe(true);
    expect(display.spawnedModules).toEqual(["hud", "draw"]);
  });

  it("respawns the display child with its last module after a crash", async () => {
    const { display, manager } = makeManager();
    await manager.runService("DisplayService", "hud");

    display.crash(); // kill -9 from outside
    expect(manager.activeService).toBeNull();

    await vi.advanceTimersByTimeAsync(2_000);
    expect(display.spawnedModules).toEqual(["hud", "hud"]); // respawned with the last module
    expect(manager.activeService).toBe(display);
    expect(manager.activeModule).toBe("hud");
  });

  it("cancels the pending respawn when another service starts first", async () => {
    const { display, video, manager } = makeManager();
    await manager.runService("DisplayService", "hud");
    display.crash();

    expect(await manager.runService("VideoService")).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(video.spawnedModules).toEqual([undefined]);
    expect(display.spawnedModules).toEqual(["hud"]); // no late respawn
  });

  it("a manual start replaces a pending respawn without a double spawn", async () => {
    const { display, manager } = makeManager();
    await manager.runService("DisplayService", "hud");
    display.crash();

    await manager.runService("DisplayService", "draw");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(display.spawnedModules).toEqual(["hud", "draw"]);
  });

  it("off cancels a pending crash respawn", async () => {
    const { display, manager } = makeManager();
    await manager.runService("DisplayService", "hud");
    display.crash();

    manager.stopAll();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(display.spawnedModules).toEqual(["hud"]);
  });
});

describe("ServiceManager video and service interplay", () => {
  it("switches display to video with kill+wait+spawn, and back", async () => {
    const { display, video, manager } = makeManager();
    await manager.runService("DisplayService", "hud");

    expect(await manager.runService("VideoService")).toBe(true);
    expect(display.kills).toEqual(["SIGTERM"]);
    expect(video.spawnedModules).toEqual([undefined]);
    expect(manager.activeService).toBe(video);

    // and back: the display child is spawned fresh with the module
    expect(await manager.runService("DisplayService", "hud")).toBe(true);
    expect(video.kills).toEqual(["SIGTERM"]);
    expect(display.spawnedModules).toEqual(["hud", "hud"]);
  });

  it("does not respawn a crashed video child (unchanged behavior)", async () => {
    const { video, manager } = makeManager();
    await manager.runService("VideoService");

    video.crash();
    expect(manager.activeService).toBeNull();

    await vi.advanceTimersByTimeAsync(10_000);
    expect(video.spawnedModules).toEqual([undefined]);
  });

  it("kills a stuck child with SIGKILL after the timeout", async () => {
    const { display, video, manager } = makeManager();
    await manager.runService("DisplayService", "hud");

    // the display ignores SIGTERM: running stays true, no exit event
    (display as any).kill = (signal: NodeJS.Signals = "SIGTERM") => {
      display.kills.push(signal);
      if (signal === "SIGKILL") {
        display.running = false;
        display.onExit?.(null, signal);
      }
      return true;
    };

    const pending = manager.runService("VideoService");
    await vi.advanceTimersByTimeAsync(3_000); // SIGTERM timeout -> SIGKILL
    await vi.advanceTimersByTimeAsync(1_000); // SIGKILL grace
    await pending;
    expect(display.kills).toEqual(["SIGTERM", "SIGKILL"]);
    expect(video.spawnedModules).toEqual([undefined]);
  });
});

describe("ServiceManager one-shot video (#75)", () => {
  it("returns to the previous module when the video ends", async () => {
    const { display, video, manager } = makeManager();
    await manager.runService("DisplayService", "soccer");
    await manager.runService("VideoService", "url:https://a/v.mp4", { returnAfter: true });
    expect(manager.returnTo).toEqual({ service: "DisplayService", module: "soccer" });

    video.onExit?.(0, null); // video finished on its own
    await Promise.resolve();
    expect(manager.activeService).toBe(display);
    expect(manager.activeModule).toBe("soccer");
    expect(manager.returnTo).toBeNull();
  });

  it("stop returns to the previous module, a normal switch forgets it", async () => {
    const { display, manager } = makeManager();
    await manager.runService("DisplayService", "hud");
    await manager.runService("VideoService", "url:https://a/v.mp4", { returnAfter: true });
    await manager.stopVideo();
    expect(manager.activeService).toBe(display);
    expect(manager.activeModule).toBe("hud");

    await manager.runService("VideoService", "url:https://a/v.mp4", { returnAfter: true });
    await manager.runService("DisplayService", "draw");
    expect(manager.returnTo).toBeNull();
  });
});
