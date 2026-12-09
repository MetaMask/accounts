// eslint-disable-next-line import-x/no-nodejs-modules
import { execFileSync, spawn } from 'node:child_process';
// eslint-disable-next-line import-x/no-nodejs-modules
import type { ChildProcess } from 'node:child_process';
// eslint-disable-next-line import-x/no-nodejs-modules
import { existsSync } from 'node:fs';
// eslint-disable-next-line import-x/no-nodejs-modules
import { dirname, join, resolve } from 'node:path';

import { SPECULOS_APDU_PORT, SPECULOS_API_PORT } from '../ledger/constants';
import { delay } from '../utils';

export type SpeculosBleConfig = {
  /** Host where Speculos is running. */
  speculosHost: string;
  /** Speculos APDU TCP port. */
  speculosApduPort: number;
  /** Speculos HTTP API port. */
  speculosApiPort: number;
  /** Control API port for the BLE bridge. */
  controlApiPort: number;
  /** BLE device name advertised to the scanner. */
  deviceName: string;
  /** Transport mode (e.g. `android-netsim`, `vhci`). */
  transport: string;
  /** Enable verbose logging. */
  verbose: boolean;
};

export type SpeculosBleLogStream = 'stdout' | 'stderr' | 'exit' | 'error';

export type SpeculosBleRunnerOptions = Partial<SpeculosBleConfig> & {
  /** Sink for BLE process output and lifecycle events; omitted output is dropped. */
  onLog?: (line: string, stream: SpeculosBleLogStream) => void;
};

const DEFAULT_CONFIG: SpeculosBleConfig = {
  speculosHost: '127.0.0.1',
  speculosApduPort: SPECULOS_APDU_PORT,
  speculosApiPort: SPECULOS_API_PORT,
  controlApiPort: 5002,
  deviceName: 'Ledger Nano X',
  transport: 'android-netsim',
  verbose: false,
};

const SIGKILL_TIMEOUT_MS = 5_000;
const CONTROL_API_TIMEOUT_MS = 2_000;

/**
 * Manages the speculos-ble Python service in `python/`. The venv lives at
 * `.venv/` and is created by `scripts/setup-python.sh`.
 */
export class SpeculosBleRunner {
  readonly #config: SpeculosBleConfig;

  readonly #onLog:
    | ((line: string, stream: SpeculosBleLogStream) => void)
    | undefined;

  #childProcess: ChildProcess | undefined;

  // Package root, two levels above `dist/ble/`. `SPECULOS_BLE_PACKAGE_DIR`
  // overrides it for copies resolved through `node_modules`.
  static get packageDir(): string {
    // eslint-disable-next-line no-restricted-globals
    const envDir = process.env.SPECULOS_BLE_PACKAGE_DIR;
    return envDir
      ? resolve(envDir)
      : // eslint-disable-next-line no-restricted-globals
        dirname(dirname(__dirname));
  }

  static get pythonDir(): string {
    return join(SpeculosBleRunner.packageDir, 'python');
  }

  // Venv directory; `SPECULOS_BLE_VENV_DIR` overrides `<packageDir>/.venv`.
  static get venvDir(): string {
    // eslint-disable-next-line no-restricted-globals
    const envVenv = process.env.SPECULOS_BLE_VENV_DIR;
    return envVenv
      ? resolve(envVenv)
      : join(SpeculosBleRunner.packageDir, '.venv');
  }

  static get venvPython(): string {
    return join(SpeculosBleRunner.venvDir, 'bin', 'python');
  }

  static isVenvReady(): boolean {
    return existsSync(SpeculosBleRunner.venvPython);
  }

  /** Run `scripts/setup-python.sh` via bash (no shell interpolation). */
  static setupVenv(): void {
    const script = join(
      SpeculosBleRunner.packageDir,
      'scripts',
      'setup-python.sh',
    );
    execFileSync('bash', [script], { stdio: 'inherit' });
  }

  constructor(options: SpeculosBleRunnerOptions = {}) {
    this.#config = { ...DEFAULT_CONFIG, ...options };
    this.#onLog = options.onLog;
  }

  get host(): string {
    return this.#config.speculosHost;
  }

  get controlApiPort(): number {
    return this.#config.controlApiPort;
  }

  get isRunning(): boolean {
    return this.#childProcess?.exitCode === null;
  }

  #logStream(
    stream: ChildProcess['stdout'],
    streamName: 'stdout' | 'stderr',
    onLog: (line: string, stream: SpeculosBleLogStream) => void,
  ): void {
    stream?.on('data', (data: Buffer) => {
      const line = data.toString().trim();
      if (line) {
        onLog(line, streamName);
      }
    });
  }

  // Start the BLE bridge Python service. Throws if the venv is not ready.
  start(): ChildProcess {
    if (!SpeculosBleRunner.isVenvReady()) {
      throw new Error(
        'Python venv not found. Run `SpeculosBleRunner.setupVenv()` or `scripts/setup-python.sh` first.',
      );
    }

    const args = [
      '-m',
      'speculos_ble',
      '--transport',
      this.#config.transport,
      '--device-name',
      this.#config.deviceName,
      '--speculos-host',
      this.#config.speculosHost,
      '--speculos-apdu-port',
      String(this.#config.speculosApduPort),
      '--speculos-api-port',
      String(this.#config.speculosApiPort),
      '--control-api-port',
      String(this.#config.controlApiPort),
    ];

    if (this.#config.verbose) {
      args.push('-v');
    }

    this.#childProcess = spawn(SpeculosBleRunner.venvPython, args, {
      cwd: SpeculosBleRunner.pythonDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        // eslint-disable-next-line no-restricted-globals
        ...process.env,
        VIRTUAL_ENV: SpeculosBleRunner.venvDir,
      },
    });

    const proc = this.#childProcess;
    const onLog = this.#onLog;
    if (onLog) {
      this.#logStream(proc.stdout, 'stdout', onLog);
      this.#logStream(proc.stderr, 'stderr', onLog);
      proc.on('error', (error: Error) => {
        onLog(error.message, 'error');
      });
      proc.on('exit', (code: number | null, signal: string | null) => {
        onLog(`exited code=${code} signal=${signal}`, 'exit');
      });
    }

    return this.#childProcess;
  }

  /** SIGTERM, then SIGKILL after 5s. Signalling an exited process is a no-op. */
  async stop(): Promise<void> {
    const proc = this.#childProcess;
    if (!proc) {
      return;
    }
    this.#childProcess = undefined;

    if (proc.exitCode !== null || proc.signalCode !== null) {
      return;
    }

    try {
      proc.kill('SIGTERM');
    } catch {
      return;
    }

    await new Promise<void>((resolveExit) => {
      const killTimer = setTimeout(() => {
        try {
          proc.kill('SIGKILL');
        } catch {
          // Already exited.
        }
        resolveExit();
      }, SIGKILL_TIMEOUT_MS);
      proc.once('exit', () => {
        clearTimeout(killTimer);
        resolveExit();
      });
    });
  }

  // Check whether the Control API responds and reports `ready`.
  async isControlApiReady(): Promise<boolean> {
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      CONTROL_API_TIMEOUT_MS,
    );
    try {
      const resp = await fetch(
        `http://${this.#config.speculosHost}:${this.#config.controlApiPort}/health`,
        { signal: controller.signal },
      );
      if (!resp.ok) {
        return false;
      }
      const json = (await resp.json()) as { status: string };
      return json.status === 'ready';
    } catch {
      return false;
    } finally {
      clearTimeout(timeout);
    }
  }

  // Poll the Control API until ready or out of retries.
  async waitForControlApi(maxRetries = 30, delayMs = 2_000): Promise<void> {
    for (let i = 0; i < maxRetries; i++) {
      if (await this.isControlApiReady()) {
        return;
      }
      await delay(delayMs);
    }
    throw new Error(
      `Control API not ready at ${this.#config.speculosHost}:${this.#config.controlApiPort} after ${maxRetries} retries`,
    );
  }

  /** Disconnect active BLE connections via the Control API (best effort). */
  async disconnectBle(): Promise<void> {
    try {
      await fetch(
        `http://${this.#config.speculosHost}:${this.#config.controlApiPort}/ble/disconnect`,
        { method: 'POST' },
      );
    } catch {
      // Best effort.
    }
  }
}
