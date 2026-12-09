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
