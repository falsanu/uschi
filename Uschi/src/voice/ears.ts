/**
 * Ears (#2): does Uschi react to her wake word right now? The mic process
 * reports it (POST /api/voice/ears) on every change and every 10 s; a
 * report that stops coming counts as "no", so a dead or hanging mic
 * process never leaves the dot green.
 */
export const EARS_MAX_AGE_MS = 25_000;

export class Ears {
  private reportedAt = -Infinity;

  constructor(private now: () => number = Date.now) {}

  report(listening: boolean): void {
    this.reportedAt = listening ? this.now() : -Infinity;
  }

  listening(): boolean {
    return this.now() - this.reportedAt < EARS_MAX_AGE_MS;
  }
}
