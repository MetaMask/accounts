export {
  EmulatorType,
  type HardwareWalletEmulator,
  type DeviceInteraction,
} from './types';

export {
  DEVICE_MODELS,
  DEFAULT_DEVICE_MODEL,
  DEFAULT_DEVICE,
  DEVICE_PRESETS,
  SPECULOS_APDU_PORT,
  SPECULOS_API_PORT,
  SPECULOS_WS_BRIDGE_PORT,
  SPECULOS_LEDGER_ADDRESSES,
  SPECULOS_LEDGER_ADDRESS,
  SPECULOS_SEED,
  getDeviceModel,
  detectRunMode,
  type DeviceModel,
  type DeviceConfig,
  type InteractionType,
  type RunMode,
} from './ledger/constants';
export { getWebHidMockScript } from './ledger/webhid-mock-script';
export {
  withRetry,
  ExponentialBackoff,
  isRetryableError,
} from './ledger/resilience';
export {
  createLedgerHidFramingSession,
  pushLedgerHidFrame,
  encodeLedgerHidResponse,
  type LedgerHidFramingSession,
} from './ledger/ledger-hid-framing';

export { SpeculosClient, type SpeculosClientOptions } from './ledger/client';

export {
  createDeviceInteraction,
  NanoInteraction,
  TouchInteraction,
  type DeviceInteraction as LedgerDeviceInteraction,
} from './ledger/device-interaction';

export { ApduBridge } from './ledger/apdu-bridge';

export {
  createProcessManager,
  type ProcessManager,
  type ProcessManagerOptions,
  type ProcessManagerStatus,
} from './ledger/process-manager';

export {
  DockerManager,
  type DockerManagerOptions,
  type DockerManagerStatus,
} from './ledger/docker-manager';

export { createEmulator } from './factory';
export { Speculos, type SpeculosOptions } from './ledger/speculos';

export {
  SpeculosBleRunner,
  type SpeculosBleConfig,
  type SpeculosBleRunnerOptions,
} from './ble/speculos-ble-runner';
