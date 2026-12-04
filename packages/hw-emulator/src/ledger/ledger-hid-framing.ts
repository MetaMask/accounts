/* eslint-disable no-restricted-globals -- Buffer is required for Ledger HID framing. */

/**
 * Ledger HID packet framing.
 *
 * Vendored from `@ledgerhq/devices`'s `lib/hid-framing` (MIT), which was
 * removed in v8. Kept behavior-compatible with the v7 implementation so
 * existing framing sessions and the APDU bridge keep working.
 */

/** HID packet size in bytes used by Ledger devices. */
const PACKET_SIZE = 64;

/** Frame tag byte used by Ledger HID framing. */
const TAG = 0x05;

/** Error thrown when an incoming HID frame fails validation. */
class LedgerHidFramingError extends Error {
  readonly id: string;

  constructor(message: string, id: string) {
    super(message);
    this.name = 'LedgerHidFramingError';
    this.id = id;
  }
}

/**
 * Accumulated response state while reassembling HID frames.
 */
export type ResponseAcc = {
  /** Accumulated APDU payload bytes. */
  data: Buffer;
  /** Total APDU payload length declared by the first frame. */
  dataLength: number;
  /** Index of the next expected frame. */
  sequence: number;
};

const INITIAL_ACC: ResponseAcc = {
  data: Buffer.alloc(0),
  dataLength: 0,
  sequence: 0,
};

/**
 * Encode a 16-bit big-endian value.
 *
 * @param value - The value to encode.
 * @returns A 2-byte buffer.
 */
function asUInt16BE(value: number): Buffer {
  const buffer = Buffer.alloc(2);
  buffer.writeUInt16BE(value, 0);
  return buffer;
}

/**
 * HID framing codec for one channel.
 */
type HidFraming = {
  /** Encode an APDU response into HID frames. */
  makeBlocks: (apdu: Buffer) => Buffer[];
  /** Reassemble one frame into the running accumulator. */
  reduceResponse: (acc: ResponseAcc | null, chunk: Buffer) => ResponseAcc;
  /** Return the complete APDU once all frames have arrived. */
  getReducedResult: (acc: ResponseAcc | null) => Buffer | undefined;
};

/**
 * Create a HID framing codec for a channel.
 *
 * @param channel - The communication channel ID.
 * @param packetSize - The HID packet size in bytes.
 * @returns The framing codec.
 */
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

/**
 * Session state for reassembling and encoding Ledger HID frames.
 */
export type LedgerHidFramingSession = {
  /** The communication channel ID. */
  channel: number;
  /** The Ledger HID framing instance for encoding/decoding. */
  framing: ReturnType<typeof createHIDframing>;
  /** The accumulated response accumulator. */
  acc: ResponseAcc | null;
};

/**
 * Create a framing session from the first HID frame.
 *
 * @param firstFrame - The first HID frame to initialize the session.
 * @returns A new framing session.
 */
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

/**
 * Push an incoming HID frame and return the complete APDU when ready.
 *
 * @param session - The framing session.
 * @param frame - The HID frame to push.
 * @returns The complete APDU buffer, or null if more frames are needed.
 */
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

/**
 * Encode a raw APDU response into HID frames.
 *
 * @param session - The framing session.
 * @param apduResponse - The raw APDU response to encode.
 * @returns An array of HID frame buffers.
 */
export function encodeLedgerHidResponse(
  session: LedgerHidFramingSession,
  apduResponse: Buffer,
): Buffer[] {
  return session.framing.makeBlocks(apduResponse);
}
