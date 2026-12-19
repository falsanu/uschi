import * as fs from "fs";

/**
 * Which ALSA device Uschi plays to and records from (#2).
 *
 * The Pi's onboard audio is off for good (ADR-0011: hardware pulsing of
 * the LED matrix and snd_bcm2835 exclude each other), and the ALSA
 * default is HDMI. So the voice path never relies on the default: it
 * picks the first USB sound card from /proc/asound/cards, or whatever
 * USCHI_AUDIO_DEVICE / USCHI_MIC_DEVICE name explicitly.
 *
 * plughw (not hw) on purpose: the plug layer converts rate and channels,
 * so Mistral's 24 kHz mono WAV plays on a 48 kHz stereo card and the
 * mic can be read as 16 kHz mono whatever the card's native format is.
 */

export interface SoundCard {
  index: number;
  /** the ALSA card id, e.g. "Device" - stable across reboots, unlike the index */
  id: string;
  driver: string;
  description: string;
}

/** Parses /proc/asound/cards ("  2 [Device         ]: USB-Audio - USB Audio Device"). */
export function parseSoundCards(text: string): SoundCard[] {
  const cards: SoundCard[] = [];
  for (const line of text.split("\n")) {
    const match = line.match(/^\s*(\d+)\s+\[(\S+)\s*\]:\s*(\S+)\s+-\s+(.*)$/);
    if (match) {
      cards.push({
        index: Number(match[1]),
        id: match[2],
        driver: match[3],
        description: match[4].trim(),
      });
    }
  }
  return cards;
}

/** The ALSA device string of the first USB card, or null when none is plugged in. */
export function usbDeviceFrom(cards: SoundCard[]): string | null {
  const usb = cards.find((card) => card.driver === "USB-Audio");
  return usb ? `plughw:CARD=${usb.id},DEV=0` : null;
}

function readCards(file = "/proc/asound/cards"): SoundCard[] {
  try {
    return parseSoundCards(fs.readFileSync(file, "utf8"));
  } catch {
    return []; // not on Linux (dev machine) or no ALSA: no card
  }
}

/**
 * The playback device: USCHI_AUDIO_DEVICE wins, else the first USB card.
 * null means "nothing to play on" - the caller logs and stays silent.
 */
export function playbackDevice(
  env: NodeJS.ProcessEnv = process.env,
  cards: () => SoundCard[] = readCards
): string | null {
  const explicit = env.USCHI_AUDIO_DEVICE?.trim();
  return explicit || usbDeviceFrom(cards());
}

/** The capture device: USCHI_MIC_DEVICE wins, else the playback device's rule. */
export function captureDevice(
  env: NodeJS.ProcessEnv = process.env,
  cards: () => SoundCard[] = readCards
): string | null {
  const explicit = env.USCHI_MIC_DEVICE?.trim();
  return explicit || playbackDevice(env, cards);
}
