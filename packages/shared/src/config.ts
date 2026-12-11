import {
  GpioMapping,
  LedMatrix,
  MatrixOptions,
  RuntimeFlag,
  RuntimeOptions,
} from "rpi-led-matrix";

// Env overrides for PWM tuning (flicker gate experiments, ADR-0001).
// These change panel behavior for EVERY module: never commit a .env
// with them set, and every value needs the human flicker gate.
const envInt = (name: string): number | undefined => {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 ? value : undefined;
};
const envPwmBits = envInt("LED_PWM_BITS");
const envLsbNanos = envInt("LED_PWM_LSB_NANOS");
const envDitherBits = envInt("LED_PWM_DITHER_BITS");
const envGpioSlowdown = envInt("LED_GPIO_SLOWDOWN");
// 0 (the library default) means no limit; typical values 60-120
const envRefreshHz = Number(process.env.LED_LIMIT_REFRESH_HZ);
/**
 * Hardware pulsing (default on, LED_HARDWARE_PULSE=0 switches it off,
 * issue #70, ADR-0011): the OE pulses come
 * from the Pi's PWM peripheral instead of a software busy-wait. The
 * software pulses are too imprecise for short PWM pulses at low
 * brightness - the A/B on klaus (demo -D4, brightness 20, identical
 * flags) striped with software pulsing and stayed calm with hardware
 * pulsing. Needs root and the onboard audio off (snd_bcm2835) -
 * the uschi2026 service runs as root, bootstrap-pi.sh blacklists audio.
 */
export const hardwarePulse = process.env.LED_HARDWARE_PULSE !== "0";

/**
 * THE matrix configuration - the single copy that used to exist seven
 * times with three different behaviors. Unified on the values that are
 * proven stable on the panel (klaus): hardware pulsing (root, ADR-0011),
 * GPIO slowdown 4, FM6126A panels, 3 chained x 2 parallel.
 * If you change anything here, re-run the human flicker gate (ADR-0001).
 */
export const matrixOptions: MatrixOptions = {
  ...LedMatrix.defaultMatrixOptions(),
  rows: 64,
  cols: 64,
  chainLength: 3,
  hardwareMapping: GpioMapping.Regular,
  // Hardware pulsing requires root and the onboard audio off; with
  // LED_HARDWARE_PULSE=0 it falls back to software pulsing (stripes at
  // low brightness, issue #70).
  disableHardwarePulsing: !hardwarePulse,
  parallel: 2,
  panelType: "FM6126A",
  showRefreshRate: false,
  pwmBits:
    envPwmBits !== undefined && envPwmBits <= 11
      ? (envPwmBits as MatrixOptions["pwmBits"])
      : LedMatrix.defaultMatrixOptions().pwmBits,
  pwmLsbNanoseconds:
    envLsbNanos ?? LedMatrix.defaultMatrixOptions().pwmLsbNanoseconds,
  pwmDitherBits:
    envDitherBits ?? LedMatrix.defaultMatrixOptions().pwmDitherBits,
  // a matrix option, not a runtime option: in runtimeOptions it was
  // silently ignored, so the #68 "refresh cap 100 Hz" test never capped
  limitRefreshRateHz:
    Number.isFinite(envRefreshHz) && envRefreshHz > 0
      ? Math.floor(envRefreshHz)
      : LedMatrix.defaultMatrixOptions().limitRefreshRateHz,
};

export const runtimeOptions: RuntimeOptions = {
  ...LedMatrix.defaultRuntimeOptions(),
  // the typings stop at 4; 5 is valid for the C++ lib (6 blanks klaus)
  gpioSlowdown: (envGpioSlowdown ?? 4) as RuntimeOptions["gpioSlowdown"],
  dropPrivileges: RuntimeFlag.Off,
};
