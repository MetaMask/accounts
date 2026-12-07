/* eslint-disable no-restricted-globals -- Buffer is required for Ledger HID framing. */

// Vendored from @ledgerhq/devices' lib/hid-framing (MIT), removed in v8.
// Kept behavior-compatible with v7 so existing sessions keep working.

const PACKET_SIZE = 64;
const TAG = 0x05;

class LedgerHidFramingError extends Error {
  readonly id: string;

  constructor(message: string, id: string) {
    super(message);
    this.name = 'LedgerHidFramingError';
    this.id = id;
  }
}

/** Accumulated response state while reassembling HID frames. */
export type ResponseAcc = {
  data: Buffer;
  dataLength: number;
  sequence: number;
};

const INITIAL_ACC: ResponseAcc = {
  data: Buffer.alloc(0),
  dataLength: 0,
  sequence: 0,
};

function asUInt16BE(value: number): Buffer {
  const buffer = Buffer.alloc(2);
  buffer.writeUInt16BE(value, 0);
  return buffer;
}

type HidFraming = {
  makeBlocks: (apdu: Buffer) => Buffer[];
  reduceResponse: (acc: ResponseAcc | null, chunk: Buffer) => ResponseAcc;
  getReducedResult: (acc: ResponseAcc | null) => Buffer | undefined;
};

function createHIDframing(channel: number, packetSize: number): HidFraming {
  return {
    makeBlocks(apdu: Buffer): Buffer[] {
      let data = Buffer.concat([asUInt16BE(apdu.length), apdu]);
      const blockSize = packetSize - 5;
      const nbBlocks = Math.ceil(data.length / blockSize);
      data = Buffer.concat([
        data,
        Buffer.alloc(nbBlocks * blockSize - data.length + 1).fill(0),
      ]);
      const blocks: Buffer[] = [];
      for (let blockIndex = 0; blockIndex < nbBlocks; blockIndex++) {
        const head = Buffer.alloc(5);
        head.writeUInt16BE(channel, 0);
        head.writeUInt8(TAG, 2);
        head.writeUInt16BE(blockIndex, 3);
        const chunk = data.slice(
          blockIndex * blockSize,
          (blockIndex + 1) * blockSize,
        );
        blocks.push(Buffer.concat([head, chunk]));
      }
      return blocks;
    },
    reduceResponse(acc: ResponseAcc | null, chunk: Buffer): ResponseAcc {
      const { data, dataLength, sequence } = acc ?? INITIAL_ACC;
      if (chunk.readUInt16BE(0) !== channel) {
        throw new LedgerHidFramingError('Invalid channel', 'InvalidChannel');
      }
      if (chunk.readUInt8(2) !== TAG) {
        throw new LedgerHidFramingError('Invalid tag', 'InvalidTag');
      }
      if (chunk.readUInt16BE(3) !== sequence) {
        throw new LedgerHidFramingError('Invalid sequence', 'InvalidSequence');
      }
      const nextDataLength = acc ? dataLength : chunk.readUInt16BE(5);
      const chunkData = chunk.slice(acc ? 5 : 7);
      let nextData = Buffer.concat([data, chunkData]);
      if (nextData.length > nextDataLength) {
        nextData = nextData.slice(0, nextDataLength);
      }
      return {
        data: nextData,
        dataLength: nextDataLength,
        sequence: sequence + 1,
      };
    },
    getReducedResult(acc: ResponseAcc | null): Buffer | undefined {
      if (acc && acc.dataLength === acc.data.length) {
        return acc.data;
      }
      return undefined;
    },
  };
}

/** Session state for reassembling and encoding Ledger HID frames. */
export type LedgerHidFramingSession = {
  channel: number;
  framing: ReturnType<typeof createHIDframing>;
  acc: ResponseAcc | null;
};

export function createLedgerHidFramingSession(
  firstFrame: Buffer,
): LedgerHidFramingSession {
  const channel = firstFrame.readUInt16BE(0);
  return {
    channel,
    framing: createHIDframing(channel, PACKET_SIZE),
    acc: null,
  };
}

// Push a frame; return the complete APDU once all frames have arrived.
export function pushLedgerHidFrame(
  session: LedgerHidFramingSession,
  frame: Buffer,
): Buffer | null {
  try {
    session.acc = session.framing.reduceResponse(session.acc, frame);
    const result = session.framing.getReducedResult(session.acc);
    if (result) {
      session.acc = null;
      return result;
    }
    return null;
  } catch (rawError: unknown) {
    const errorId =
      rawError && typeof rawError === 'object' && 'id' in rawError
        ? String((rawError as { id: string }).id)
        : '';
    if (errorId === 'InvalidChannel') {
      return null;
    }
    throw rawError;
  }
}

// Encode a raw APDU response into HID frames.
export function encodeLedgerHidResponse(
  session: LedgerHidFramingSession,
  apduResponse: Buffer,
): Buffer[] {
  return session.framing.makeBlocks(apduResponse);
}
