// eslint-disable-next-line import-x/no-nodejs-modules
import net from 'node:net';

import { createAsyncMutex, delay } from '../utils';
import { SPECULOS_APDU_PORT, SPECULOS_API_PORT } from './constants';
import { withRetry, isRetryableError } from './resilience';

const DEFAULT_CONNECT_TIMEOUT_MS = 10_000;
const DEFAULT_DISCONNECT_TIMEOUT_MS = 5_000;

export type SpeculosClientOptions = {
  /** Hostname for the APDU TCP socket. */
  apduHost?: string;
  /** Port for the APDU TCP socket. */
  apduPort?: number;
  /** Hostname for the REST API. */
  apiHost?: string;
  /** Port for the REST API. */
  apiPort?: number;
  /** Timeout in milliseconds for APDU exchanges and API requests. */
  timeout?: number;
  /** Timeout in milliseconds for establishing the APDU TCP connection (default 10s). */
  connectTimeout?: number;
};

/** TCP and REST client for a Speculos emulator instance. */
export class SpeculosClient {
  #apduSocket: net.Socket | null = null;

  readonly #options: Required<SpeculosClientOptions>;

  #connected = false;

  #healthy = false;

  readonly #exchangeMutex = createAsyncMutex();

  #resetChain: Promise<void> = Promise.resolve();

  /**
   * Incremented by every connect attempt and by disconnect(), so background
   * reconnects queued before a disconnect abandon instead of resurrecting the
   * connection.
   */
  #connectionGeneration = 0;

  constructor(options: SpeculosClientOptions = {}) {
    this.#options = {
      apduHost: '127.0.0.1',
      apduPort: SPECULOS_APDU_PORT,
      apiHost: '127.0.0.1',
      apiPort: SPECULOS_API_PORT,
      timeout: 30000,
      connectTimeout: DEFAULT_CONNECT_TIMEOUT_MS,
      ...options,
    };
  }

  /**
   * Connect to the APDU TCP socket, failing after `connectTimeout` even for a
   * host that neither accepts nor refuses.
   */
  async connect(): Promise<void> {
    if (this.#connected) {
      return;
    }

    this.#connectionGeneration += 1;
    const generation = this.#connectionGeneration;

    await new Promise<void>((resolve, reject) => {
      const socket = net.createConnection({
        host: this.#options.apduHost,
        port: this.#options.apduPort,
      });
      this.#apduSocket = socket;

      let connectTimer: ReturnType<typeof setTimeout> | undefined;

      let onConnectError: (socketError: Error) => void = () => undefined;

      const failConnect = (error: Error): void => {
        if (connectTimer) {
          clearTimeout(connectTimer);
        }
        socket.removeListener('error', onConnectError);
        // Swallow errors emitted while the dying socket is destroyed.
        socket.on('error', () => undefined);
        socket.destroy();
        if (this.#apduSocket === socket) {
          this.#apduSocket = null;
        }
        reject(error);
      };

      // Connect-phase listener: removed once the promise settles so later
      // socket errors can't reject it again.
      onConnectError = (socketError: Error): void => {
        failConnect(socketError);
      };

      connectTimer = setTimeout(() => {
        connectTimer = undefined;
        failConnect(
          new Error(
            `Timed out connecting to Speculos APDU endpoint ${this.#options.apduHost}:${this.#options.apduPort} after ${this.#options.connectTimeout}ms`,
          ),
        );
      }, this.#options.connectTimeout);

      socket.on('connect', () => {
        if (connectTimer) {
          clearTimeout(connectTimer);
        }
        socket.removeListener('error', onConnectError);
        if (generation !== this.#connectionGeneration) {
          // A disconnect() or newer connect superseded this attempt.
          socket.destroy();
          resolve();
          return;
        }
        // Persistent handler: tracks health only, and only for the current socket.
        socket.on('error', () => {
          if (this.#apduSocket === socket) {
            this.#healthy = false;
          }
        });
        this.#connected = true;
        this.#healthy = true;
        resolve();
      });

      socket.on('close', () => {
        if (this.#apduSocket === socket) {
          this.#connected = false;
          this.#healthy = false;
        }
      });

      socket.on('error', onConnectError);
    });
  }

  // Send an APDU and receive the response, serialized across concurrent callers.
  async exchange(apdu: Buffer): Promise<Buffer> {
    if (!this.#apduSocket || !this.#connected) {
      throw new Error('Not connected to Speculos');
    }

    const { release } = await this.#exchangeMutex.acquire();

    try {
      // Drain any in-flight post-timeout reconnect first, so buffered stale
      // bytes from a previous timed-out exchange can't leak into this one.
      await this.#resetChain;

      if (!this.#apduSocket || !this.#connected) {
        throw new Error('Not connected to Speculos');
      }

      return await this.exchangeOnce(apdu);
    } finally {
      release();
    }
  }

  // Send a single APDU frame without mutual exclusion. On timeout the socket is
  // destroyed and reconnected so a late reply can't answer the next exchange.
  async exchangeOnce(apdu: Buffer): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      // eslint-disable-next-line prefer-const
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      // eslint-disable-next-line prefer-const
      let cleanup: () => void;

      const onData = (data: Buffer): void => {
        chunks.push(data);
        // eslint-disable-next-line no-restricted-globals
        const combined = Buffer.concat(chunks);

        if (combined.length < 4) {
          return;
        }
        const payloadSize = combined.readUInt32BE(0);
        const expectedTotal = 4 + payloadSize + 2;
        if (combined.length < expectedTotal) {
          return;
        }

        if (timeoutId) {
          clearTimeout(timeoutId);
        }
        cleanup();
        resolve(combined.subarray(4, expectedTotal));
      };

      const onError = (exchangeError: Error): void => {
        if (timeoutId) {
          clearTimeout(timeoutId);
        }
        cleanup();
        reject(exchangeError);
      };

      cleanup = (): void => {
        if (this.#apduSocket) {
          this.#apduSocket.off('data', onData);
          this.#apduSocket.off('error', onError);
        }
      };

      if (!this.#apduSocket) {
        reject(new Error('APDU socket not initialized'));
        return;
      }
      this.#apduSocket.on('data', onData);
      this.#apduSocket.on('error', onError);

      timeoutId = setTimeout(() => {
        cleanup();
        // Drop the socket and any late response buffered in it.
        this.#resetConnectionAfterTimeout();
        reject(new Error('APDU exchange timeout'));
      }, this.#options.timeout);

      // eslint-disable-next-line no-restricted-globals
      const lengthHeader = Buffer.alloc(4);
      lengthHeader.writeUInt32BE(apdu.length, 0);
      // eslint-disable-next-line no-restricted-globals
      this.#apduSocket.write(Buffer.concat([lengthHeader, apdu]));
    });
  }

  /**
   * Destroy the current socket and reconnect in the background, discarding any
   * stale buffered data. Failures leave the client disconnected.
   */
  #resetConnectionAfterTimeout(): void {
    this.#connectionGeneration += 1;
    const scheduledGeneration = this.#connectionGeneration;
    const socket = this.#apduSocket;
    this.#apduSocket = null;
    this.#connected = false;
    this.#healthy = false;
    if (socket) {
      socket.removeAllListeners();
      socket.destroy();
    }
    this.#resetChain = this.#resetChain.then(async () =>
      this.#reconnectAfterTimeout(scheduledGeneration),
    );
  }

  // Never rejects: a failed reconnect just leaves the client disconnected.
  async #reconnectAfterTimeout(scheduledGeneration: number): Promise<void> {
    if (scheduledGeneration !== this.#connectionGeneration) {
      return;
    }
    try {
      await this.connect();
    } catch {
      // The emulator may be gone; stay disconnected.
    }
  }

  /**
   * Disconnect and await the socket close (bounded by a 5s force-destroy
   * fallback).
   */
  async disconnect(): Promise<void> {
    // Bump the generation before the early return so a disconnect with no live
    // socket can still invalidate an in-flight reconnect.
    this.#connectionGeneration += 1;
    const socket = this.#apduSocket;
    if (!socket) {
      return;
    }
    this.#apduSocket = null;
    this.#connected = false;
    this.#healthy = false;
    socket.removeAllListeners();

    if (socket.readyState === 'closed') {
      return;
    }

    await new Promise<void>((resolve) => {
      const closeTimer = setTimeout(() => {
        socket.destroy();
      }, DEFAULT_DISCONNECT_TIMEOUT_MS);
      socket.once('close', () => {
        clearTimeout(closeTimer);
        resolve();
      });
      socket.once('error', () => {
        socket.destroy();
      });
      socket.end();
    });
  }

  // Connect with automatic retries: one initial attempt plus up to
  // `reconnectAttempts` reconnects.
  async connectWithRetry(options?: {
    autoReconnect?: boolean;
    reconnectAttempts?: number;
    reconnectDelayMs?: number;
  }): Promise<void> {
    const autoReconnect = options?.autoReconnect ?? true;
    const maxReconnects = options?.reconnectAttempts ?? 5;
    const reconnectDelay = options?.reconnectDelayMs ?? 1000;

    if (this.#connected) {
      return;
    }

    let attempts = 0;
    while (!this.#connected && attempts <= maxReconnects) {
      try {
        await this.connect();
      } catch (connectError: unknown) {
        attempts += 1;
        if (!autoReconnect || attempts > maxReconnects) {
          throw connectError;
        }
        await delay(reconnectDelay);
      }
    }
  }

  // Exchange an APDU with retries on transient errors.
  async exchangeWithRetry(apdu: Buffer, maxAttempts = 3): Promise<Buffer> {
    const exchangeFn = async (): Promise<Buffer> => this.exchange(apdu);
    return withRetry<Buffer>(exchangeFn, {
      maxRetries: maxAttempts - 1,
      shouldRetry: (retryError: Error) => isRetryableError(retryError),
      onRetry: (retryError: Error, attempt: number) => {
        console.warn(
          `[SpeculosClient] APDU exchange retry ${attempt} due to: ${retryError.message ?? retryError}`,
        );
      },
    });
  }

  isHealthy(): boolean {
    return this.#connected && this.#healthy;
  }
}
