export {
  EmulatorType,
  type HardwareWalletEmulator,
  type DeviceInteraction,
} from './types';

export { createEmulator } from './factory';

export { Speculos, type SpeculosOptions } from './ledger/speculos';
export {
  SpeculosClient,
  type SpeculosClientOptions,
  type APDUResponse,
} from './ledger/client';
export { ApduBridge } from './ledger/apdu-bridge';
export {
  createDeviceInteraction,
  NanoInteraction,
  TouchInteraction,
  type DeviceInteraction as LedgerDeviceInteraction,
} from './ledger/device-interaction';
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
export { getWebHidMockScript } from './ledger/webhid-mock-script';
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

export {
  SpeculosBleRunner,
  type SpeculosBleConfig,
  type SpeculosBleRunnerOptions,
} from './ble/speculos-ble-runner';

export {
  QrEmulator,
  type QrEmulatorOptions,
  type QrKeyringBridge,
  type QrScanRequest,
  type QrSignatureRequest,
  QrScanRequestType,
} from './qr/emulator';
export {
  type QrPairMode,
  type SerializedUR,
  synthesizeAccountUR,
  buildCryptoAccountUR,
  buildCryptoHDKeyUR,
  deriveAccountAddress,
  deriveKey,
} from './qr/core/ur-synth';
export {
  signRequest,
  decodeSignRequest,
  derivePrivateKey,
} from './qr/core/signer';
export {
  parseXfp,
  pathToComponents,
  createKeypath,
  createCryptoHDKey,
  createCryptoOutput,
  createCryptoAccount,
} from './qr/core/registry';
export { encodeToFragments, createEncoder } from './qr/codec/encoder';
export { FragmentDecoder, decodeFragments } from './qr/codec/decoder';
export { renderQrPng } from './qr/render/png';
export {
  renderUrToY4m,
  ensureFfmpegAvailable,
  isFfmpegAvailable,
  FfmpegUnavailableError,
} from './qr/render/y4m';
export { decodeQrImage, decodeQrScreenshots } from './qr/decode/screenshots';
export {
  QR_EMULATOR_SEED,
  QR_EMULATOR_ROOT_DERIVATION_PATH,
  QR_EMULATOR_ACCOUNT_PATH,
  QR_EMULATOR_CHILDREN_PATH,
  QR_EMULATOR_ACCOUNT_DERIVATION_PATH,
  QR_EMULATOR_DEFAULT_XFP,
  QR_EMULATOR_ADDRESS,
  QR_FRAGMENT_SIZE,
  QR_REFRESH_MS,
  QR_CODE_SIZE_PX,
  QR_UPPERCASE,
} from './qr/constants';

export {
  TrezorEmulator,
  type TrezorEmulatorOptions,
} from './trezor/trezor-emulator';
export {
  TrezorControllerClient,
  type ControllerClientOptions,
  type SetupParams,
} from './trezor/controller-client';
export {
  createSidecarManager,
  type TrezorSidecarManager,
  type SidecarManagerOptions,
} from './trezor/sidecar-manager';
export { getTrezorConnectSrcInjectionScript } from './trezor/html-injector';
export { TrezorDockerManager } from './trezor/docker-manager';
export {
  TrezorDeviceInteraction,
  type DeviceInteraction as TrezorDeviceInteractionType,
} from './trezor/device-interaction';
export {
  MODEL_PROFILES,
  type TrezorModel,
  type ModelProfile,
} from './trezor/model-profiles';
export {
  TREZOR_EMULATOR_SEED,
  TREZOR_DEFAULT_MODEL,
  TREZOR_CONNECT_SRC,
  TREZOR_TRANSPORT_BRIDGE_PORT,
  TREZOR_CONTROLLER_PORT,
  TREZOR_EMULATOR_PORT,
  TREZOR_MSG,
} from './trezor/constants';
