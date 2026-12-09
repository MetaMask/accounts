import type { WebSocket as WsWebSocket } from 'ws';
import { WebSocket as WsWebSocketClass } from 'ws';

import { ApduBridge } from './apdu-bridge';
import { SpeculosClient } from './client';
import * as ledgerHidFraming from './ledger-hid-framing';
import type { LedgerHidFramingSession } from './ledger-hid-framing';

// Capture every WebSocketServer instance created by the module under test so
// tests can emit server events directly. The real implementation is preserved.
jest.mock('ws', () => {
  const actual = jest.requireActual('ws');
  const instances: unknown[] = [];
  class CapturingWebSocketServer extends actual.WebSocketServer {
    constructor(...args: ConstructorParameters<typeof actual.WebSocketServer>) {
      super(...args);
      instances.push(this);
    }
  }
  return {
    ...actual,
    WebSocketServer: CapturingWebSocketServer,
    __testInstances: instances,
  };
});

/** The subset of a WebSocketServer used by the tests. */
type CapturedWsServer = {
  address: () => { port: number } | string | null;
  emit: (event: string | symbol, ...args: unknown[]) => boolean;
};

/**
 * Create a mock WebSocket connection.
 *
 * @returns The mock WebSocket.
 */
function createMockWebSocket(): WsWebSocket {
  return { send: jest.fn() } as unknown as WsWebSocket;
}

describe('ApduBridge', () => {
  describe('constructor', () => {
    it('creates an instance with client and port', () => {
      const client = new SpeculosClient();
      const bridge = new ApduBridge(client, 9876);
      expect(bridge.getPort()).toBe(9876);
    });

    it('returns the client', () => {
      const client = new SpeculosClient();
      const bridge = new ApduBridge(client, 9876);
      expect(bridge.getClient()).toBe(client);
    });
  });

  describe('start and stop', () => {
    it('starts and stops the WebSocket server', async () => {
      const client = new SpeculosClient();
      const bridge = new ApduBridge(client, 0);
      await bridge.start();
      expect(bridge.getPort()).toBe(0);
      await bridge.stop();
    });

    it('stop resolves when not started', async () => {
      const client = new SpeculosClient();
      const bridge = new ApduBridge(client, 9877);
      await bridge.stop();
      expect(true).toBe(true);
    });

    it('rejects start when the port is already in use', async () => {
      const firstBridge = new ApduBridge(new SpeculosClient(), 0);
      await firstBridge.start();

      const captured = getCapturedServers();
      const firstAddress = captured[captured.length - 1]?.address();
      const port =
        firstAddress && typeof firstAddress === 'object'
          ? firstAddress.port
          : 0;

      const secondBridge = new ApduBridge(new SpeculosClient(), port);
      await expect(secondBridge.start()).rejects.toThrow('EADDRINUSE');

      await firstBridge.stop();
      // The failed bridge cleaned up its reference, so stop is a no-op.
      await secondBridge.stop();
    });

    it('routes post-listening server errors to console.error instead of the settled start promise', async () => {
      const bridge = new ApduBridge(new SpeculosClient(), 0);
      const logSpy = jest
        .spyOn(console, 'log')
        .mockImplementation(() => undefined);
      await bridge.start();
      const captured = getCapturedServers();
      const server = captured[captured.length - 1];
      expect(server).toBeDefined();

      const errorSpy = jest
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);
      try {
        server?.emit('error', new Error('late server failure'));
        expect(errorSpy).toHaveBeenCalledWith(
          expect.stringContaining('late server failure'),
        );
      } finally {
        errorSpy.mockRestore();
        logSpy.mockRestore();
        await bridge.stop();
      }
    });

    it('replies with an error for non-JSON messages', async () => {
      const bridge = new ApduBridge(new SpeculosClient(), 0);
      await bridge.start();
      const captured = getCapturedServers();
      const address = captured[captured.length - 1]?.address();
      const port = address && typeof address === 'object' ? address.port : 0;
      expect(port).not.toBe(0);

      const ws = new WsWebSocketClass(`ws://127.0.0.1:${port}`);
      const received = new Promise<string>((resolve) => {
        ws.on('message', (data: Buffer) => {
          resolve(data.toString());
        });
      });
      ws.on('open', () => {
        ws.send('this is not json');
      });

      const message = await received;
      expect(message).toContain('APDU_ERROR');
      expect(message).toContain('Invalid JSON message');

      ws.close();
      await bridge.stop();
    });
  });

  describe('injectNextErrorResponse', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('does not throw', () => {
      const client = new SpeculosClient();
      const bridge = new ApduBridge(client, 9878);
      expect(() => bridge.injectNextErrorResponse(0x6d00)).not.toThrow();
    });

    it('applies the injected error to the next exchange by default', async () => {
      const { bridge, exchangeMock, encodeMock } = setupHandleHidSendTest([
        Buffer.from([0xe0, 0x02, 0x00, 0x00, 0x00]),
      ]);

      bridge.injectNextErrorResponse(0x6982);
      await bridge.handleHidSend(createMockWebSocket(), { id: 1, data: [] });

      expect(exchangeMock).toHaveBeenCalledTimes(1);
      expect(encodeMock.mock.calls[0]?.[1]).toStrictEqual(
        Buffer.from([0x69, 0x82]),
      );
    });

    it('keeps the injection queued until an APDU matches the matcher', async () => {
      const { bridge, exchangeMock, encodeMock } = setupHandleHidSendTest([
        Buffer.from([0xe0, 0x02, 0x00, 0x00, 0x00]),
        Buffer.from([0xe0, 0x08, 0x00, 0x00, 0x00]),
      ]);

      bridge.injectNextErrorResponse(0x6d00, (apdu) => apdu[1] === 0x08);

      // Non-matching exchange: real response passes through.
      await bridge.handleHidSend(createMockWebSocket(), { id: 1, data: [] });
      expect(encodeMock.mock.calls[0]?.[1]).toStrictEqual(
        Buffer.from([0x41, 0x42, 0x90, 0x00]),
      );

      // Matching exchange: injected error replaces the response.
      await bridge.handleHidSend(createMockWebSocket(), { id: 2, data: [] });
      expect(exchangeMock).toHaveBeenCalledTimes(2);
      expect(encodeMock.mock.calls[1]?.[1]).toStrictEqual(
        Buffer.from([0x6d, 0x00]),
      );
    });
  });
});

/**
 * Get the WebSocketServer instances captured by the ws module mock.
 *
 * @returns The captured server instances.
 */
function getCapturedServers(): CapturedWsServer[] {
  return jest.requireMock('ws').__testInstances;
}

/**
 * Mock the framing codec so pushes yield isolated APDUs.
 *
 * @returns The encode spy.
 */
function mockFramingSession(): jest.SpyInstance<
  Buffer[],
  [LedgerHidFramingSession, Buffer]
> {
  jest
    .spyOn(ledgerHidFraming, 'createLedgerHidFramingSession')
    .mockReturnValue({
      channel: 0,
      framing: {} as never,
      acc: null,
    });
  return jest
    .spyOn(ledgerHidFraming, 'encodeLedgerHidResponse')
    .mockReturnValue([Buffer.alloc(1)]);
}

/**
 * Set up a handleHidSend test with mocked framing and client exchange.
 *
 * @param apdus - The APDUs returned by pushLedgerHidFrame, in order.
 * @param exchangeResponse - The response returned by the client exchange mock.
 * @returns The bridge, the exchange mock, and the encode mock.
 */
function setupHandleHidSendTest(
  apdus: Buffer[],
  exchangeResponse: Buffer = Buffer.from([0x41, 0x42, 0x90, 0x00]),
): {
  bridge: ApduBridge;
  exchangeMock: jest.SpyInstance<Promise<Buffer>, [Buffer]>;
  encodeMock: jest.SpyInstance<Buffer[], [LedgerHidFramingSession, Buffer]>;
} {
  const client = new SpeculosClient();
  const bridge = new ApduBridge(client, 0);

  const pushMock = jest.spyOn(ledgerHidFraming, 'pushLedgerHidFrame');
  for (const apdu of apdus) {
    pushMock.mockReturnValueOnce(apdu);
  }
  const encodeMock = mockFramingSession();
  const exchangeMock = jest
    .spyOn(client, 'exchange')
    .mockResolvedValue(exchangeResponse);

  return { bridge, exchangeMock, encodeMock };
}
