// eslint-disable-next-line import-x/no-nodejs-modules
import { EventEmitter } from 'node:events';
import { WebSocketServer } from 'ws';
import type { WebSocket as WsWebSocket } from 'ws';

import { createAsyncMutex, delay, getErrorMessage } from '../utils';
import { SpeculosClient } from './client';
import type { DeviceInteraction } from './device-interaction';
import {
  createLedgerHidFramingSession,
  encodeLedgerHidResponse,
  pushLedgerHidFrame,
} from './ledger-hid-framing';
import type { LedgerHidFramingSession } from './ledger-hid-framing';

const LEDGER_CLA = 0xe0;
const INS_GET_APP_CONFIGURATION = 0x06;
const INS_SIGN_TRANSACTION = 0x04;
const INS_SIGN_PERSONAL_MESSAGE = 0x08;
const INS_SIGN_MESSAGE_V2 = 0x1a;
const INS_SIGN_TYPED_DATA = 0x20;
const INS_SIGN_TYPED_DATA_V2 = 0x22;

/** Instruction bytes that start a signing flow. */
const SIGNING_INS = new Set([
  INS_SIGN_TRANSACTION,
  INS_SIGN_PERSONAL_MESSAGE,
  INS_SIGN_MESSAGE_V2,
  INS_SIGN_TYPED_DATA,
  INS_SIGN_TYPED_DATA_V2,
]);

/** P1 byte marking the first chunk of a multi-chunk signing APDU. */
const P1_FIRST_CHUNK = 0x00;
const P1_CONTINUATION_CHUNK = 0x80;

/** CLA, INS, P1, P2 and the payload length. */
const APDU_HEADER_LENGTH = 5;

const STATUS_WORD_OK_SW1 = 0x90;
const STATUS_WORD_OK_SW2 = 0x00;

/** Empty continuation APDU used to collect the final signing acknowledgement. */
// eslint-disable-next-line no-restricted-globals
const EMPTY_SIGN_TX_CONTINUATION_APDU = Buffer.from([
  LEDGER_CLA,
  INS_SIGN_TRANSACTION,
  P1_CONTINUATION_CHUNK,
  0x00,
  0x00,
]);

/** App-configuration flags byte with the blind-signing bit set. */
const BLIND_SIGNING_FLAGS_ENABLED = 0x01;

const SIGNING_READY_DELAY_MS = 500;
const SIGNING_APPROVAL_DELAY_MS = 1500;
const FORCE_CLOSE_TIMEOUT_MS = 1000;

/** Path-count byte + one 4-byte path component + at least one RLP byte. */
const MIN_SIGN_TX_FIRST_CHUNK_DATA_LENGTH = 6;

/**
 * Per-connection framing and sign-transaction progress. Kept off the bridge so
 * concurrent connections can't corrupt each other's counters.
 */
type WsConnectionState = {
  framingSession: LedgerHidFramingSession | null;
  signTxTotalDataLen: number | null;
  signTxDataSent: number;
};

type RlpDecodeResult = {
  /** Number of bytes in the RLP header. */
  headerSize: number;
  /** Decoded payload length. */
  length: number;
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

  readonly #emitter = new EventEmitter();

  readonly #signingReadyEmitter = new EventEmitter();

  readonly #connectionState = new WeakMap<WsWebSocket, WsConnectionState>();

  readonly #signingMutex = createAsyncMutex();

  #injectedErrorStatusCode: number | null = null;

  #injectedErrorMatcher: InjectedErrorMatcher | null = null;

  constructor(client: SpeculosClient, port: number) {
    this.#client = client;
    this.#port = port;
    this.#emitter.setMaxListeners(20);
  }

  async waitForSigningApdu(timeout = 30000): Promise<Buffer> {
    return this.#waitForEvent<Buffer>(
      this.#emitter,
      'signing-apdu',
      timeout,
      'signing APDU',
    );
  }

  async waitForSigningApduAndApprove(
    interaction: DeviceInteraction,
    timeout = 30000,
  ): Promise<Buffer> {
    return this.#waitAndApprove(timeout, async () =>
      interaction.approveTransaction(),
    );
  }

  async waitForSigningApduAndApproveSigning(
    interaction: DeviceInteraction,
    timeout = 30000,
  ): Promise<Buffer> {
    return this.#waitAndApprove(timeout, async () =>
      interaction.approveSigning(),
    );
  }

  async waitForSigningApduAndApproveBlindSigning(
    interaction: DeviceInteraction,
    timeout = 30000,
    scrollCount?: number,
  ): Promise<Buffer> {
    const apdu = await this.waitForSigningApdu(timeout);
    await this.waitForSigningReady(timeout);
    await interaction.approveBlindSigning(scrollCount);
    return apdu;
  }

  async waitForSigningReady(timeout = 30000): Promise<void> {
    return this.#waitForEvent<void>(
      this.#signingReadyEmitter,
      'signing-ready',
      timeout,
      'signing ready',
    );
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
      signTxTotalDataLen: null,
      signTxDataSent: 0,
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

  async #waitForEvent<TResult>(
    emitter: EventEmitter,
    event: string,
    timeout: number,
    label: string,
  ): Promise<TResult> {
    let timer: ReturnType<typeof setTimeout>;
    return new Promise((resolve, reject) => {
      const handler = (value: TResult): void => {
        clearTimeout(timer);
        resolve(value);
      };
      timer = setTimeout(() => {
        emitter.removeListener(event, handler);
        reject(new Error(`Timeout waiting for ${label}`));
      }, timeout);
      emitter.once(event, handler);
    });
  }

  async #waitAndApprove(
    timeout: number,
    approve: () => Promise<void>,
  ): Promise<Buffer> {
    const apdu = await this.waitForSigningApdu(timeout);
    await delay(SIGNING_APPROVAL_DELAY_MS);
    await approve();
    return apdu;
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

    const isSignTx = apdu[0] === LEDGER_CLA && apdu[1] === INS_SIGN_TRANSACTION;
    const isSigningIns =
      apdu[0] === LEDGER_CLA && SIGNING_INS.has(apdu[1] ?? -1);
    const isSignTxFirst = isSignTx && apdu[2] === P1_FIRST_CHUNK;
    const isSignTxContinuation = isSignTx && apdu[2] === P1_CONTINUATION_CHUNK;
    const dataLen =
      apdu.length > APDU_HEADER_LENGTH ? apdu.length - APDU_HEADER_LENGTH : 0;

    this.#updateSignTxProgress(state, apdu, {
      isSignTxFirst,
      isSignTxContinuation,
      dataLen,
    });

    const isSigningFirstChunk = isSigningIns && apdu[2] === P1_FIRST_CHUNK;
    const isOtherSigning = isSigningIns && apdu[1] !== INS_SIGN_TRANSACTION;

    // Emitted before taking the mutex so waiters see queued APDUs too.
    if (isSigningFirstChunk || isOtherSigning) {
      this.#emitter.emit('signing-apdu', apdu);
    }

    const isLastSignTxChunk =
      isSignTxContinuation &&
      state.signTxTotalDataLen !== null &&
      state.signTxDataSent >= state.signTxTotalDataLen;
    const isSingleChunkSignTx =
      isSignTxFirst &&
      state.signTxTotalDataLen !== null &&
      state.signTxDataSent >= state.signTxTotalDataLen;
    const shouldStartSigningTimer =
      isSigningIns && (!isSignTx || isLastSignTxChunk || isSingleChunkSignTx);

    const signingLock = isSigningIns
      ? await this.#signingMutex.acquire()
      : null;
    const wasQueuedSigning = signingLock?.wasQueued ?? false;

    let signingReadyFired = false;
    const signingReadyTimer =
      shouldStartSigningTimer && !wasQueuedSigning
        ? setTimeout(() => {
            signingReadyFired = true;
            this.#signingReadyEmitter.emit('signing-ready');
          }, SIGNING_READY_DELAY_MS)
        : null;
    const shouldEmitSigningReadyOnLastChunk =
      (isLastSignTxChunk || isSingleChunkSignTx) && !signingReadyFired;

    let response: Buffer;

    try {
      response = await this.#client.exchange(apdu);

      if (signingReadyTimer) {
        clearTimeout(signingReadyTimer);
      }

      if (shouldEmitSigningReadyOnLastChunk && !signingReadyFired) {
        signingReadyFired = true;
        this.#signingReadyEmitter.emit('signing-ready');
      }

      const isLastChunkWithAck =
        (isSignTxContinuation || isSingleChunkSignTx) &&
        state.signTxTotalDataLen !== null &&
        state.signTxDataSent >= state.signTxTotalDataLen &&
        response.length === 2 &&
        response[0] === STATUS_WORD_OK_SW1 &&
        response[1] === STATUS_WORD_OK_SW2;

      if (isLastChunkWithAck) {
        const readyTimer = setTimeout(() => {
          signingReadyFired = true;
          this.#signingReadyEmitter.emit('signing-ready');
        }, SIGNING_READY_DELAY_MS);
        response = await this.#client.exchange(EMPTY_SIGN_TX_CONTINUATION_APDU);
        clearTimeout(readyTimer);
        state.signTxTotalDataLen = null;
        state.signTxDataSent = 0;
      } else if (!isSignTx || (isSingleChunkSignTx && response.length > 2)) {
        state.signTxTotalDataLen = null;
        state.signTxDataSent = 0;
      }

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
    } finally {
      signingLock?.release();
    }
  }

  #updateSignTxProgress(
    state: WsConnectionState,
    apdu: Buffer,
    flags: {
      isSignTxFirst: boolean;
      isSignTxContinuation: boolean;
      dataLen: number;
    },
  ): void {
    if (flags.isSignTxFirst && apdu.length > APDU_HEADER_LENGTH) {
      const totalPayloadLen = this.parseTxPayloadLength(
        apdu.subarray(APDU_HEADER_LENGTH),
      );
      if (totalPayloadLen !== null) {
        state.signTxTotalDataLen = totalPayloadLen;
        state.signTxDataSent = flags.dataLen;
      }
    } else if (flags.isSignTxContinuation) {
      state.signTxDataSent += flags.dataLen;
    }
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

  /**
   * Parse the total payload length from the first sign-transaction chunk.
   * The RLP starts right after the derivation path.
   *
   * @param firstChunkData - Payload bytes from the first chunk.
   * @returns The total payload length, or null if parsing fails.
   */
  parseTxPayloadLength(firstChunkData: Buffer): number | null {
    if (firstChunkData.length < MIN_SIGN_TX_FIRST_CHUNK_DATA_LENGTH) {
      return null;
    }
    try {
      const pathCount = firstChunkData[0] ?? 0;
      const pathBytes = pathCount * 4;
      const txStart = 1 + pathBytes;
      if (txStart >= firstChunkData.length) {
        return null;
      }
      const txData = firstChunkData.subarray(txStart);
      if (txData.length === 0) {
        return null;
      }
      const rlpResult = this.decodeRlpLength(txData, 0);
      if (!rlpResult) {
        return null;
      }
      return pathBytes + 1 + rlpResult.headerSize + rlpResult.length;
    } catch {
      return null;
    }
  }

  decodeRlpLength(data: Buffer, offset: number): RlpDecodeResult | null {
    if (offset >= data.length) {
      return null;
    }
    const prefix = data[offset];
    if (prefix === undefined) {
      return null;
    }
    if (prefix <= 0x7f) {
      return { headerSize: 0, length: 1 };
    }
    if (prefix <= 0xb7) {
      return { headerSize: 1, length: prefix - 0x80 };
    }
    if (prefix > 0xbf && prefix <= 0xf7) {
      return { headerSize: 1, length: prefix - 0xc0 };
    }

    // Long string (0xb8–0xbf) or long list (0xf8+): the low bits give the
    // length-of-length byte count.
    const lenOfLen = prefix - (prefix <= 0xbf ? 0xb7 : 0xf7);
    if (offset + 1 + lenOfLen > data.length) {
      return null;
    }
    let length = 0;
    for (let byteIdx = 0; byteIdx < lenOfLen; byteIdx++) {
      // eslint-disable-next-line no-bitwise
      length = (length << 8) | (data[offset + 1 + byteIdx] ?? 0);
    }
    return { headerSize: 1 + lenOfLen, length };
  }
}
