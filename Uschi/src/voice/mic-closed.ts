import fs from "fs";
import path from "path";

/**
 * Is the Pi's mic really closed (#2)? Asks ALSA instead of trusting that
 * a process ended: every capture stream must be "closed". Only reads.
 */
export function micClosed(root = "/proc/asound"): boolean {
  if (!fs.existsSync(root)) {
    return true; // no sound cards, e.g. on a Mac
  }
  return fs
    .readdirSync(root, { recursive: true })
    .map(String)
    .filter((file) => /^card\d+\/pcm\d+c\/sub\d+\/status$/.test(file))
    .every((file) => fs.readFileSync(path.join(root, file), "utf8").startsWith("closed"));
}

/** Waits until the mic is closed; false when it still is not after maxMs. */
export async function waitForMicClosed(
  closed: () => boolean = micClosed,
  maxMs = 5000
): Promise<boolean> {
  const end = Date.now() + maxMs;
  while (!closed()) {
    if (Date.now() >= end) {
      return false;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return true;
}
