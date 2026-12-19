import { describe, it, expect } from "vitest";
import { parseSoundCards, usbDeviceFrom, playbackDevice, captureDevice } from "../../src/voice/audio-device";

// /proc/asound/cards on klaus with the C-Media USB adapter (2026-12-19)
const KLAUS = ` 0 [vc4hdmi0       ]: vc4-hdmi - vc4-hdmi-0
                      vc4-hdmi-0
 1 [vc4hdmi1       ]: vc4-hdmi - vc4-hdmi-1
                      vc4-hdmi-1
 2 [Device         ]: USB-Audio - USB Audio Device
                      C-Media Electronics Inc. USB Audio Device at usb-0000:01:00.0-1.2, full speed
`;

describe("audio device", () => {
  it("parses /proc/asound/cards", () => {
    const cards = parseSoundCards(KLAUS);
    expect(cards.map((c) => [c.index, c.id, c.driver])).toEqual([
      [0, "vc4hdmi0", "vc4-hdmi"],
      [1, "vc4hdmi1", "vc4-hdmi"],
      [2, "Device", "USB-Audio"],
    ]);
  });

  it("picks the USB card by its stable id, never HDMI or onboard", () => {
    expect(usbDeviceFrom(parseSoundCards(KLAUS))).toBe("plughw:CARD=Device,DEV=0");
    const onboardOnly = " 0 [Headphones     ]: bcm2835_headpho - bcm2835 Headphones\n";
    expect(usbDeviceFrom(parseSoundCards(onboardOnly))).toBeNull();
  });

  it("lets USCHI_AUDIO_DEVICE / USCHI_MIC_DEVICE win", () => {
    const cards = () => parseSoundCards(KLAUS);
    expect(playbackDevice({}, cards)).toBe("plughw:CARD=Device,DEV=0");
    expect(playbackDevice({ USCHI_AUDIO_DEVICE: "bluealsa" }, cards)).toBe("bluealsa");
    expect(captureDevice({ USCHI_AUDIO_DEVICE: "bluealsa" }, cards)).toBe("bluealsa");
    expect(captureDevice({ USCHI_MIC_DEVICE: "plughw:CARD=Mic,DEV=0" }, cards)).toBe(
      "plughw:CARD=Mic,DEV=0"
    );
    expect(playbackDevice({}, () => [])).toBeNull();
  });
});
