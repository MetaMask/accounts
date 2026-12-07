// eslint-disable-next-line import-x/no-nodejs-modules
import net from 'node:net';

import { createAsyncMutex, delay } from '../utils';
import { SPECULOS_APDU_PORT, SPECULOS_API_PORT } from './constants';
import { withRetry, isRetryableError } from './resilience';

const DEFAULT_CONNECT_TIMEOUT_MS = 10_000;
const DEFAULT_DISCONNECT_TIMEOUT_MS = 5_000;

/** GET_APP_CONFIGURATION: CLA 0xe0, INS 0x06, no payload. */
const GET_APP_CONFIGURATION_APDU = 'e006000000';

/** Status word trailing every APDU response payload. */
const STATUS_WORD_LENGTH = 2;

const CLASSIC_APP_CONFIG_PAYLOAD_LENGTH = 4;
const APP_CONFIG_FLAGS_OFFSET = 0;
const APP_CONFIG_MAJOR_OFFSET = 1;
const APP_CONFIG_MINOR_OFFSET = 2;
const APP_CONFIG_PATCH_OFFSET = 3;
const EXTENDED_APP_CONFIG_FLAGS_OFFSET = 7;

/** Blind-signing bit of the app-configuration flags byte. */
const BLIND_SIGNING_FLAG_MASK = 0x01;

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

export type APDUResponse = {
  /** Hex-encoded response data. */
  data: string;
};

/** TCP and REST client for a Speculos emulator instance. */
export class SpeculosClient {
  #apduSocket: net.Socket | null = null;

  readonly #baseUrl: string;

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

    this.#baseUrl = `http://${this.#options.apiHost}:${this.#options.apiPort}`;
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

  async fetchEndpoint(
    urlPath: string,
    init: RequestInit & { timeout?: number } = {},
  ): Promise<Response> {
    const { timeout: fetchTimeout = this.#options.timeout, ...requestInit } =
      init;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), fetchTimeout);
    try {
      const response = await fetch(`${this.#baseUrl}${urlPath}`, {
        ...requestInit,
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(
          `Speculos API ${urlPath} returned ${response.status}: ${await response.text().catch(() => '')}`,
        );
      }
      return response;
    } finally {
      clearTimeout(timer);
    }
  }

  // POST a JSON body; callers that need the response parse it themselves.
  async #postJson(urlPath: string, body: unknown): Promise<Response> {
    return this.fetchEndpoint(urlPath, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  async pressButton(button: 'left' | 'right' | 'both'): Promise<void> {
    await this.#postJson(`/button/${button}`, {
      action: 'press-and-release',
    });
  }

  async fingerTap(
    tapX: number,
    tapY: number,
    durationSeconds = 0.1,
  ): Promise<void> {
    await this.#postJson('/finger', {
      action: 'press-and-release',
      x: tapX,
      y: tapY,
      delay: durationSeconds,
    });
  }

  async fingerSwipe(
    startX: number,
    startY: number,
    endX: number,
    endY: number,
    durationSeconds = 0.3,
  ): Promise<void> {
    await this.#postJson('/finger', {
      action: 'press-and-release',
      x: startX,
      y: startY,
      x2: endX,
      y2: endY,
      delay: durationSeconds,
    });
  }

  async getScreenshot(): Promise<Buffer> {
    const response = await this.fetchEndpoint('/screenshot');
    const arrayBuffer = await response.arrayBuffer();
    // eslint-disable-next-line no-restricted-globals
    return Buffer.from(arrayBuffer);
  }

  async getEvents(): Promise<
    { text?: string; x: number; y: number; w: number; h: number }[]
  > {
    const response = await this.fetchEndpoint('/events');
    const data = (await response.json()) as {
      events: { text?: string; x: number; y: number; w: number; h: number }[];
    };
    return data.events;
  }

  // Send raw JSON rules; deliberately no Content-Type header.
  async setAutomation(rulesJson: string): Promise<void> {
    await this.fetchEndpoint('/automation', {
      method: 'POST',
      body: rulesJson,
    });
  }

  async clearAutomation(): Promise<void> {
    await this.fetchEndpoint('/automation', {
      method: 'POST',
      body: JSON.stringify({ version: 1, rules: [] }),
    });
  }

  // Query the Ethereum app version and blind-signing status via APDU.
  async getAppConfiguration(): Promise<{
    major: number;
    minor: number;
    patch: number;
    blindSigningEnabled: boolean;
  }> {
    const resp = await this.sendAPDU(GET_APP_CONFIGURATION_APDU);
    // eslint-disable-next-line no-restricted-globals
    const bytes = Buffer.from(resp.data, 'hex');
    const payloadLen = bytes.length - STATUS_WORD_LENGTH;
    const flagsOffset =
      payloadLen === CLASSIC_APP_CONFIG_PAYLOAD_LENGTH
        ? APP_CONFIG_FLAGS_OFFSET
        : EXTENDED_APP_CONFIG_FLAGS_OFFSET;
    const versionByte = (offset: number): number =>
      payloadLen > offset ? (bytes[offset] ?? 0) : 0;
    const flags = versionByte(flagsOffset);
    // eslint-disable-next-line no-bitwise
    const blindSigningEnabled = (flags & BLIND_SIGNING_FLAG_MASK) !== 0;

    return {
      major: versionByte(APP_CONFIG_MAJOR_OFFSET),
      minor: versionByte(APP_CONFIG_MINOR_OFFSET),
      patch: versionByte(APP_CONFIG_PATCH_OFFSET),
      blindSigningEnabled,
    };
  }

  // Send a raw hex-encoded APDU via the REST API.
  async sendAPDU(data: string): Promise<APDUResponse> {
    const response = await this.#postJson('/apdu', { data });
    return response.json();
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
