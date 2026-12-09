// eslint-disable-next-line import-x/no-nodejs-modules
import { execFile } from 'node:child_process';
// eslint-disable-next-line import-x/no-nodejs-modules
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
// eslint-disable-next-line import-x/no-nodejs-modules
import { tmpdir } from 'node:os';
// eslint-disable-next-line import-x/no-nodejs-modules
import path from 'node:path';
// eslint-disable-next-line import-x/no-nodejs-modules
import { promisify } from 'node:util';

import { delay } from '../utils';

const execFileAsync = promisify(execFile);

const CONTAINER_NAME_PREFIX = 'metamask-speculos';
const HEALTH_CHECK_INTERVAL_MS = 1000;
const HEALTH_CHECK_TIMEOUT_MS = 60_000;
const DEFAULT_STOP_TIMEOUT_MS = 30_000;

/**
 * Injectable `docker` CLI runner. Production uses promisified `execFile`;
 * tests substitute a fake.
 */
export type DockerCommandRunner = (
  command: string,
  args: string[],
  options: { timeout: number; env?: Record<string, string | undefined> },
) => Promise<{ stdout: string; stderr: string }>;

async function isContainerHealthy(
  containerName: string,
  runDocker: DockerCommandRunner,
): Promise<boolean> {
  try {
    const { stdout } = await runDocker(
      'docker',
      ['inspect', '--format={{.State.Health.Status}}', containerName],
      { timeout: HEALTH_CHECK_TIMEOUT_MS },
    );
    return stdout.trim() === 'healthy';
  } catch {
    return false;
  }
}

// Compose project/container names allow only lowercase, digits, `-`, `_`.
function sanitizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9_-]/gu, '-');
}

export type DockerManagerOptions = {
  /** Path to the docker-compose.yml file. */
  composeFile: string;
  /** TCP port for the APDU protocol. */
  apduPort: number;
  /** TCP port for the REST API. */
  apiPort: number;
  /** Path to the Ethereum app ELF binary. */
  app: string;
  /** Speculos device model identifier. */
  model?: string;
  /** BIP-39 mnemonic seed. */
  seed?: string;
  /** Display backend. */
  display?: string;
  /** Whether to load NVRAM state. */
  loadNvram?: boolean;
  /** Maximum time in milliseconds to wait for the container to start. */
  startTimeout?: number;
  /** Maximum time in milliseconds to wait for the container to stop. */
  stopTimeout?: number;
  /** Container name. Defaults to a unique name derived from the APDU port. */
  containerName?: string;
  /** Compose project name. Defaults to a name derived from the APDU port. */
  projectName?: string;
  /** Injectable `docker` CLI runner for tests. */
  execFileAsync?: DockerCommandRunner;
};

export type DockerManagerStatus = 'idle' | 'starting' | 'running' | 'stopping';

/**
 * Manage a Speculos Docker container via docker-compose. Each instance pins
 * its own container and project name through a generated compose override so
 * multiple managers can run concurrently.
 */
export class DockerManager {
  readonly #options: DockerManagerOptions;

  readonly #exec: DockerCommandRunner;

  readonly #containerName: string;

  readonly #projectName: string;

  #containerStatus: DockerManagerStatus = 'idle';

  #overrideDir: string | null = null;

  constructor(options: DockerManagerOptions) {
    this.#options = options;
    this.#exec = options.execFileAsync ?? execFileAsync;
    this.#containerName = sanitizeName(
      options.containerName ?? `${CONTAINER_NAME_PREFIX}-${options.apduPort}`,
    );
    this.#projectName = sanitizeName(
      options.projectName ?? `${CONTAINER_NAME_PREFIX}-${options.apduPort}`,
    );
  }

  getContainerName(): string {
    return this.#containerName;
  }

  getProjectName(): string {
    return this.#projectName;
  }

  // Environment variables for docker-compose substitution.
  buildDockerEnv(): Record<string, string> {
    const env: Record<string, string> = {
      SPECULOS_DEVICE: this.#options.model ?? 'nanosp',
      SPECULOS_ELF_FILENAME: path.basename(this.#options.app),
      SPECULOS_APDU_PORT: String(this.#options.apduPort),
      SPECULOS_API_PORT: String(this.#options.apiPort),
    };
    if (this.#options.seed) {
      env.SPECULOS_SEED = this.#options.seed;
    }
    if (this.#options.display) {
      env.SPECULOS_DISPLAY = this.#options.display;
    }
    return env;
  }

  // Compose flags pinning this instance's file, override, and project.
  #composeArgsFor(overrideDir: string): string[] {
    return [
      '-f',
      this.#options.composeFile,
      '-f',
      path.join(overrideDir, 'docker-compose.override.yml'),
      '-p',
      this.#projectName,
    ];
  }

  // Write the override file pinning the container name; return compose flags.
  async #prepareComposeArgs(): Promise<string[]> {
    const overrideDir = await mkdtemp(
      path.join(tmpdir(), `${CONTAINER_NAME_PREFIX}-`),
    );
    this.#overrideDir = overrideDir;
    await writeFile(
      path.join(overrideDir, 'docker-compose.override.yml'),
      `services:\n  speculos:\n    container_name: ${this.#containerName}\n`,
      'utf8',
    );
    return this.#composeArgsFor(overrideDir);
  }

  async #removeOverrideDir(): Promise<void> {
    if (this.#overrideDir) {
      await rm(this.#overrideDir, { recursive: true, force: true });
      this.#overrideDir = null;
    }
  }

  async #runComposeDown(overrideDir: string, timeoutMs: number): Promise<void> {
    // `docker compose down --timeout` takes seconds.
    const timeoutSeconds = String(Math.max(1, Math.round(timeoutMs / 1000)));
    await this.#exec(
      'docker',
      [
        'compose',
        ...this.#composeArgsFor(overrideDir),
        'down',
        '--timeout',
        timeoutSeconds,
      ],
      { timeout: timeoutMs },
    );
  }

  /**
   * Start the container and wait for health checks. On failure `docker compose
   * down` runs before the original error is rethrown.
   */
  async start(): Promise<void> {
    if (this.#containerStatus !== 'idle') {
      throw new Error(
        `Docker container not idle (current: ${this.#containerStatus})`,
      );
    }
    this.#containerStatus = 'starting';

    const env = this.buildDockerEnv();
    const timeout = this.#options.startTimeout ?? HEALTH_CHECK_TIMEOUT_MS;

    let composeArgs: string[];
    try {
      composeArgs = await this.#prepareComposeArgs();
    } catch (prepareError) {
      this.#containerStatus = 'idle';
      throw prepareError;
    }

    try {
      // Compose variable substitution reads the process env; `up` has no -e.
      // eslint-disable-next-line no-restricted-globals
      const childEnv = { ...process.env, ...env };

      await this.#exec('docker', ['compose', ...composeArgs, 'up', '-d'], {
        timeout,
        env: childEnv,
      });

      const deadline = Date.now() + timeout;
      while (Date.now() < deadline) {
        if (await isContainerHealthy(this.#containerName, this.#exec)) {
          this.#containerStatus = 'running';
          return;
        }
        await delay(HEALTH_CHECK_INTERVAL_MS);
      }

      throw new Error(
        `Docker container health check timed out after ${timeout}ms`,
      );
    } catch (startError: unknown) {
      const overrideDir = this.#overrideDir;
      if (overrideDir) {
        const stopTimeout =
          this.#options.stopTimeout ?? DEFAULT_STOP_TIMEOUT_MS;
        try {
          await this.#runComposeDown(overrideDir, stopTimeout);
        } catch {
          // Best effort — surface the original error instead.
        }
      }
      await this.#removeOverrideDir().catch(() => undefined);
      this.#containerStatus = 'idle';
      throw startError;
    }
  }

  /**
   * Stop and remove the container. Still runs when the status is idle if a
   * failed start left an override directory behind.
   */
  async stop(): Promise<void> {
    if (this.#containerStatus === 'idle' && this.#overrideDir === null) {
      return;
    }
    this.#containerStatus = 'stopping';

    const timeout = this.#options.stopTimeout ?? DEFAULT_STOP_TIMEOUT_MS;

    try {
      if (this.#overrideDir) {
        await this.#runComposeDown(this.#overrideDir, timeout);
      }
    } finally {
      await this.#removeOverrideDir().catch(() => undefined);
      this.#containerStatus = 'idle';
    }
  }

  getStatus(): DockerManagerStatus {
    return this.#containerStatus;
  }
}
