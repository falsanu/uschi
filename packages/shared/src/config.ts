import {
  GpioMapping,
  LedMatrix,
  MatrixOptions,
  RuntimeFlag,
  RuntimeOptions,
} from "rpi-led-matrix";

/**
 * THE matrix configuration - the single copy that used to exist seven
 * times with three different behaviors. Unified on the values that are
 * proven stable on the panel (klaus): software pulsing (non-root),
 * GPIO slowdown 4, FM6126A panels, 3 chained x 2 parallel.
 * If you change anything here, re-run the human flicker gate (ADR-0001).
 */
export const matrixOptions: MatrixOptions = {
  ...LedMatrix.defaultMatrixOptions(),
  rows: 64,
  cols: 64,
  chainLength: 3,
  hardwareMapping: GpioMapping.Regular,
  // Hardware pulsing requires root; uschi runs non-root with setcap.
  disableHardwarePulsing: true,
  parallel: 2,
  panelType: "FM6126A",
  showRefreshRate: false,
};

export const runtimeOptions: RuntimeOptions = {
  ...LedMatrix.defaultRuntimeOptions(),
  gpioSlowdown: 4,
  dropPrivileges: RuntimeFlag.Off,
};
