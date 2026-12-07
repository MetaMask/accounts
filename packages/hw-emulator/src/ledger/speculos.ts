// eslint-disable-next-line import-x/no-nodejs-modules
import { dirname, join } from 'node:path';

import type {
  HardwareWalletEmulator,
  DeviceInteraction as SharedDeviceInteraction,
} from '../types';
import { getErrorMessage } from '../utils';
import { ApduBridge } from './apdu-bridge';
import { SpeculosClient } from './client';
import {
  getDeviceModel,
  detectRunMode,
  SPECULOS_SEED,
  DEFAULT_DEVICE,
} from './constants';
import type { DeviceModel, DeviceConfig, RunMode } from './constants';
import { createDeviceInteraction } from './device-interaction';
import type { DeviceInteraction } from './device-interaction';
import { DockerManager } from './docker-manager';
import { createProcessManager } from './process-manager';
import type { ProcessManager } from './process-manager';
import { getWebHidMockScript } from './webhid-mock-script';

export type SpeculosOptions = {
  /** Device model or model identifier string (defaults to 'flex'). */
  device?: DeviceModel | string;
  /** BIP-39 mnemonic seed (defaults to SPECULOS_SEED). */
  seed?: string;
  /** TCP port for the APDU protocol. */
  apduPort?: number;
  /** TCP port for the REST API. */
  apiPort?: number;
  /** TCP port for the WebSocket bridge. */
  wsBridgePort?: number;
  /** Execution mode — 'native' or 'docker' (auto-detected by default). */
  mode?: RunMode;
  /** Path to the Speculos binary (required in native mode). */
  binary?: string;
  /** Display backend (defaults to 'headless'). */
  display?: string;
  /** Whether to load NVRAM state (defaults to true). */
  loadNvram?: boolean;
  /** Maximum time in milliseconds to wait for the emulator to start. */
  startTimeout?: number;
};

type ResolvedConfig = {
  deviceModel: DeviceModel;
  deviceConfig: DeviceConfig;
  seed: string;
  mode: RunMode;
};

const DEFAULT_DISPLAY = 'headless';

/** Options shared by the native process manager and the Docker manager. */
type BaseManagerOptions = {
  app: string;
  model: string;
  seed: string;
  apduPort: number;
  apiPort: number;
  display: string;
  loadNvram: boolean;
  startTimeout?: number;
};

/** Manages the full lifecycle of a Speculos Ledger emulator. */
export class Speculos implements HardwareWalletEmulator {
  readonly #options: SpeculosOptions;

  #resolvedConfig: ResolvedConfig | null = null;

  #processManager: ProcessManager | null = null;

  #dockerManager: DockerManager | null = null;

  #bridgeInstance: ApduBridge | null = null;

  #clientInstance: SpeculosClient | null = null;

  #interactionInstance: DeviceInteraction | null = null;

  #started = false;

  constructor(options: SpeculosOptions = {}) {
    this.#options = options;
  }

  // Resolve and cache the effective configuration, filling in defaults.
  resolveConfig(): ResolvedConfig {
    if (this.#resolvedConfig) {
      return this.#resolvedConfig;
    }

    const deviceModel =
      typeof this.#options.device === 'string'
        ? getDeviceModel(this.#options.device)
        : (this.#options.device ?? getDeviceModel());

    const deviceConfig: DeviceConfig = {
      id: 'default',
      apduPort: this.#options.apduPort ?? DEFAULT_DEVICE.apduPort,
      apiPort: this.#options.apiPort ?? DEFAULT_DEVICE.apiPort,
      wsBridgePort: this.#options.wsBridgePort ?? DEFAULT_DEVICE.wsBridgePort,
    };

    this.#resolvedConfig = {
      deviceModel,
      deviceConfig,
      seed: this.#options.seed ?? SPECULOS_SEED,
      mode: this.#options.mode ?? detectRunMode(),
    };

    return this.#resolvedConfig;
  }

  #packagePath(...segments: string[]): string {
    // eslint-disable-next-line no-restricted-globals
    return join(__dirname, '..', '..', ...segments);
  }

  // Path to the Ethereum app ELF binary for the configured device.
  getElfPath(): string {
    return this.#packagePath('apps', this.resolveConfig().deviceModel.elfFile);
  }

  // Path to the bundled NVRAM state file.
  getNvramPath(): string {
    return this.#packagePath('nvram', 'main_nvram.bin');
  }

  // Path to the bundled docker-compose.yml.
  getDockerComposePath(): string {
    return this.#packagePath('docker-compose.yml');
  }

  // Resolve the binary via @metamask/speculos-up, or null if not installed.
  async #resolveSpeculosUpBinary(): Promise<string | null> {
    try {
      const mod = (await import('@metamask/speculos-up' as string)) as {
        getSpeculosBinaryPath: () => string | null;
      };
      return mod.getSpeculosBinaryPath();
    } catch {
      return null;
    }
  }

  // Start the emulator and connect the client. A failure after the
  // process/container started cleans up everything before rethrowing.
  async start(): Promise<void> {
    if (this.#started) {
      throw new Error('Speculos already started');
    }

    const config = this.resolveConfig();

    if (config.mode === 'native') {
      await this.startNative(config);
    } else {
      await this.startDocker(config);
    }

    try {
      this.#clientInstance = new SpeculosClient({
        apduPort: config.deviceConfig.apduPort,
        apiPort: config.deviceConfig.apiPort,
      });

      await this.#clientInstance.connectWithRetry({
        autoReconnect: true,
        reconnectAttempts: 5,
        reconnectDelayMs: 2000,
      });

      this.#interactionInstance = createDeviceInteraction(
        this.#clientInstance,
        config.deviceModel,
      );
    } catch (startError: unknown) {
      await this.#cleanup();
      throw startError;
    }

    this.#started = true;
  }

  #baseManagerOptions(config: ResolvedConfig): BaseManagerOptions {
    return {
      app: this.getElfPath(),
      model: config.deviceModel.speculosModel,
      seed: config.seed,
      apduPort: config.deviceConfig.apduPort,
      apiPort: config.deviceConfig.apiPort,
      display: this.#options.display ?? DEFAULT_DISPLAY,
      loadNvram: this.#options.loadNvram ?? true,
      ...(this.#options.startTimeout === undefined
        ? {}
        : { startTimeout: this.#options.startTimeout }),
    };
  }

  // Start Speculos as a native process (Linux only).
  async startNative(config: ResolvedConfig): Promise<void> {
    const speculosUpBinary = await this.#resolveSpeculosUpBinary();
    const binary = this.#options.binary ?? speculosUpBinary ?? 'speculos';
    const loadNvram = this.#options.loadNvram ?? true;

    this.#processManager = createProcessManager({
      ...this.#baseManagerOptions(config),
      binary,
      // Speculos opens `main_nvram.bin` from the cwd, so run from the bundled
      // nvram/ directory. Docker mounts the same file at /speculos.
      ...(loadNvram ? { cwd: dirname(this.getNvramPath()) } : {}),
    });

    await this.#processManager.start();
  }

  // Start Speculos via Docker Compose.
  async startDocker(config: ResolvedConfig): Promise<void> {
    this.#dockerManager = new DockerManager({
      ...this.#baseManagerOptions(config),
      composeFile: this.getDockerComposePath(),
    });

    await this.#dockerManager.start();
  }

  async stop(): Promise<void> {
    await this.#cleanup();
    this.#started = false;
  }

  // Best-effort teardown; never throws and runs every step.
  async #cleanup(): Promise<void> {
    const bridge = this.#bridgeInstance;
    const processManager = this.#processManager;
    const dockerManager = this.#dockerManager;
    const client = this.#clientInstance;

    this.#bridgeInstance = null;
    this.#processManager = null;
    this.#dockerManager = null;
    this.#clientInstance = null;
    this.#interactionInstance = null;

    const stoppers: [string, () => Promise<void>][] = [];
    if (bridge) {
      stoppers.push(['bridge', async (): Promise<void> => bridge.stop()]);
    }
    if (processManager) {
      stoppers.push([
        'process manager',
        async (): Promise<void> => processManager.stop(),
      ]);
    }
    if (dockerManager) {
      stoppers.push([
        'docker manager',
        async (): Promise<void> => dockerManager.stop(),
      ]);
    }
    if (client) {
      stoppers.push(['client', async (): Promise<void> => client.disconnect()]);
    }

    for (const [name, stopFn] of stoppers) {
      try {
        await stopFn();
      } catch (stopError: unknown) {
        console.error(
          `[Speculos] Error stopping ${name}: ${getErrorMessage(stopError)}`,
        );
      }
    }
  }

  getClient(): SpeculosClient {
    if (!this.#clientInstance) {
      throw new Error('Speculos not started. Call start() first.');
    }
    return this.#clientInstance;
  }

  getInteraction(): SharedDeviceInteraction {
    if (!this.#interactionInstance) {
      throw new Error('Speculos not started. Call start() first.');
    }
    return this.#interactionInstance;
  }

  // Start a WebSocket bridge relaying HID-framed APDUs. Throws if not started,
  // or if a bridge is already running.
  async startBridge(wsPort?: number): Promise<ApduBridge> {
    if (!this.#clientInstance) {
      throw new Error('Speculos not started. Call start() first.');
    }
    if (this.#bridgeInstance) {
      throw new Error(
        'A bridge is already running. Call stop() before starting another bridge.',
      );
    }

    const port = wsPort ?? this.resolveConfig().deviceConfig.wsBridgePort;

    this.#bridgeInstance = new ApduBridge(this.#clientInstance, port);
    await this.#bridgeInstance.start();
    return this.#bridgeInstance;
  }

  // Browser-side WebHID mock script for the WebSocket bridge.
  getWebHIDMockScript(wsPort?: number): string {
    const port = wsPort ?? this.resolveConfig().deviceConfig.wsBridgePort;
    return getWebHidMockScript(port);
  }

  isRunning(): boolean {
    return this.#started;
  }

  getDeviceModel(): DeviceModel {
    return this.resolveConfig().deviceModel;
  }

  getDeviceConfig(): DeviceConfig {
    return this.resolveConfig().deviceConfig;
  }

  async approveTransaction(): Promise<void> {
    return this.getInteraction().approveTransaction();
  }

  async approveSigning(): Promise<void> {
    return this.getInteraction().approveSigning();
  }

  async rejectTransaction(): Promise<void> {
    return this.getInteraction().rejectTransaction();
  }

  async navigateToMainMenu(): Promise<void> {
    return this.getInteraction().navigateToMainMenu();
  }
}
