import { WebSocketServer } from 'ws';
import type { WebSocket as WsWebSocket } from 'ws';

import { getErrorMessage } from '../utils';
import { SpeculosClient } from './client';
import {
  createLedgerHidFramingSession,
  encodeLedgerHidResponse,
  pushLedgerHidFrame,
} from './ledger-hid-framing';
import type { LedgerHidFramingSession } from './ledger-hid-framing';

const LEDGER_CLA = 0xe0;
const INS_GET_APP_CONFIGURATION = 0x06;

const STATUS_WORD_OK_SW1 = 0x90;
const STATUS_WORD_OK_SW2 = 0x00;

/** App-configuration flags byte with the blind-signing bit set. */
const BLIND_SIGNING_FLAGS_ENABLED = 0x01;

const FORCE_CLOSE_TIMEOUT_MS = 1000;

/**
 * Per-connection framing state. Kept off the bridge so concurrent connections
 * can't corrupt each other's framing sessions.
 */
type WsConnectionState = {
  framingSession: LedgerHidFramingSession | null;
};

/** A parsed bridge protocol message; malformed messages arrive partially filled. */
type BridgeMessage = {
  id?: number | undefined;
  type?: string | undefined;
  data?: unknown;
};

export type InjectedErrorMatcher = (apdu: Buffer) => boolean;

function isNumberArray(value: unknown): value is number[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === 'number')
  );
}

function parseBridgeMessage(raw: string): BridgeMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return null;
  }
  const record = parsed as Record<string, unknown>;
  return {
    id: typeof record.id === 'number' ? record.id : undefined,
    type: typeof record.type === 'string' ? record.type : undefined,
    data: record.data,
  };
}

/** WebSocket bridge relaying HID-framed APDUs between the WebHID mock and Speculos. */
export class ApduBridge {
  #wss: WebSocketServer | null = null;

  readonly #client: SpeculosClient;

  readonly #port: number;

  readonly #connectionState = new WeakMap<WsWebSocket, WsConnectionState>();

  #injectedErrorStatusCode: number | null = null;

  #injectedErrorMatcher: InjectedErrorMatcher | null = null;

  constructor(client: SpeculosClient, port: number) {
    this.#client = client;
    this.#port = port;
  }

  getClient(): SpeculosClient {
    return this.#client;
  }

  // Queue an error status word for an upcoming exchange. Without a matcher it
  // applies to the next exchange on any connection; with one it stays queued
  // until a matching APDU arrives.
  injectNextErrorResponse(
    statusCode: number,
    matcher?: InjectedErrorMatcher,
  ): void {
    this.#injectedErrorStatusCode = statusCode;
    this.#injectedErrorMatcher = matcher ?? null;
  }

  #createConnectionState(): WsConnectionState {
    return {
      framingSession: null,
    };
  }

  #getConnectionState(ws: WsWebSocket): WsConnectionState {
    let state = this.#connectionState.get(ws);
    if (!state) {
      state = this.#createConnectionState();
      this.#connectionState.set(ws, state);
    }
    return state;
  }

  #send(ws: WsWebSocket, payload: Record<string, unknown>): void {
    ws.send(JSON.stringify(payload));
  }

  async start(): Promise<void> {
    return new Promise((resolve, reject) => {
      const wss = new WebSocketServer({ port: this.#port });
      this.#wss = wss;

      wss.on('connection', (ws: WsWebSocket) => {
        this.#connectionState.set(ws, this.#createConnectionState());

        ws.on('message', (data: Buffer): void => {
          this.#handleMessage(ws, data).catch((caughtError: unknown) => {
            this.#send(ws, {
              type: 'APDU_ERROR',
              error: getErrorMessage(caughtError),
            });
          });
        });

        ws.on('close', () => {
          this.#connectionState.delete(ws);
        });
      });

      // Startup listener is removed on 'listening'. Rejecting an already
      // settled promise would silently swallow later errors, so a persistent
      // logger takes over below.
      const onStartupError = (serverError: Error): void => {
        wss.removeListener('error', onStartupError);
        this.#wss = null;
        reject(serverError);
      };
      wss.on('error', onStartupError);

      wss.on('listening', () => {
        wss.removeListener('error', onStartupError);
        wss.on('error', (serverError: Error) => {
          console.error(
            `[ApduBridge] Server error on port ${this.#port}: ${serverError.message}`,
          );
        });
        console.log(`[ApduBridge] Server listening on port ${this.#port}`);
        resolve();
      });
    });
  }

  async #handleMessage(ws: WsWebSocket, data: Buffer): Promise<void> {
    const message = parseBridgeMessage(data.toString());
    if (!message) {
      this.#send(ws, { type: 'APDU_ERROR', error: 'Invalid JSON message' });
      return;
    }

    if (message.type === 'DEBUG') {
      return;
    }

    try {
      if (message.type === 'HID_SEND') {
        if (!isNumberArray(message.data)) {
          throw new Error('HID_SEND message requires a numeric data array');
        }
        await this.handleHidSend(ws, { id: message.id, data: message.data });
        return;
      }

      // APDU_REQUEST bypasses HID reassembly and the signing lock entirely.
      if (message.type === 'APDU_REQUEST') {
        if (!isNumberArray(message.data)) {
          throw new Error('APDU_REQUEST message requires a numeric data array');
        }
        // eslint-disable-next-line no-restricted-globals
        const apduData = Buffer.from(message.data);
        const response = await this.#client.exchange(apduData);

        this.#send(ws, {
          type: 'APDU_RESPONSE',
          id: message.id,
          data: Array.from(response),
        });
      }
    } catch (bridgeError: unknown) {
      this.#send(ws, {
        type: 'APDU_ERROR',
        id: message.id,
        error: getErrorMessage(bridgeError),
      });
    }
  }

  // Reassemble HID frames into an APDU, forward it to Speculos, and send the
  // framed response back.
  async handleHidSend(
    ws: WsWebSocket,
    message: { id?: number | undefined; data: number[] },
  ): Promise<void> {
    // eslint-disable-next-line no-restricted-globals
    const frame = Buffer.from(message.data);
    const state = this.#getConnectionState(ws);

    state.framingSession ??= createLedgerHidFramingSession(frame);

    const apdu = pushLedgerHidFrame(state.framingSession, frame);
    if (!apdu) {
      this.#send(ws, { type: 'HID_FRAME_ACK', id: message.id });
      return;
    }

    let response = await this.#client.exchange(apdu);
    response = this.#applyInjectedError(apdu, response);
    response = this.#forceBlindSigningFlag(apdu, response);

    const responseFrames = encodeLedgerHidResponse(
      state.framingSession,
      response,
    );

    for (const responseFrame of responseFrames) {
      this.#send(ws, {
        type: 'HID_RECV',
        id: message.id,
        data: Array.from(responseFrame),
      });
    }

    this.#send(ws, { type: 'HID_EXCHANGE_COMPLETE', id: message.id });

    state.framingSession = null;
  }

  #applyInjectedError(apdu: Buffer, response: Buffer): Buffer {
    const statusCode = this.#injectedErrorStatusCode;
    const matcher = this.#injectedErrorMatcher;
    if (statusCode === null || (matcher !== null && !matcher(apdu))) {
      return response;
    }
    this.#injectedErrorStatusCode = null;
    this.#injectedErrorMatcher = null;
    // eslint-disable-next-line no-restricted-globals
    return Buffer.from([Math.floor(statusCode / 256), statusCode % 256]);
  }

  // Speculos' canned app-config response can report data signing as disabled,
  // which makes browser clients abort signing flows. Force the flag on.
  #forceBlindSigningFlag(apdu: Buffer, response: Buffer): Buffer {
    if (
      apdu[0] !== LEDGER_CLA ||
      apdu[1] !== INS_GET_APP_CONFIGURATION ||
      response.length < 3 ||
      response[response.length - 2] !== STATUS_WORD_OK_SW1 ||
      response[response.length - 1] !== STATUS_WORD_OK_SW2 ||
      response[0] === BLIND_SIGNING_FLAGS_ENABLED
    ) {
      return response;
    }
    // eslint-disable-next-line no-restricted-globals
    return Buffer.from([BLIND_SIGNING_FLAGS_ENABLED, ...response.subarray(1)]);
  }

  async stop(): Promise<void> {
    return new Promise((resolve) => {
      if (!this.#wss) {
        resolve();
        return;
      }

      this.#wss.clients.forEach((client) => {
        client.terminate();
      });

      const forceCloseTimer = setTimeout(() => {
        if (this.#wss) {
          this.#wss = null;
          resolve();
        }
      }, FORCE_CLOSE_TIMEOUT_MS);

      this.#wss.close(() => {
        clearTimeout(forceCloseTimer);
        this.#wss = null;
        resolve();
      });
    });
  }

  getPort(): number {
    return this.#port;
  }
}
