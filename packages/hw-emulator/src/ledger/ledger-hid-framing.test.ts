import type { LedgerHidFramingSession } from './ledger-hid-framing';
import {
  createLedgerHidFramingSession,
  encodeLedgerHidResponse,
  pushLedgerHidFrame,
} from './ledger-hid-framing';

/** HID packet size used by Ledger devices. */
const PACKET_SIZE = 64;

/**
 * Build a session for a channel by seeding a first frame.
 *
 * @param channel - The communication channel ID.
 * @returns A framing session for that channel.
 */
function createSession(channel: number): LedgerHidFramingSession {
  const firstFrame = Buffer.alloc(PACKET_SIZE);
  firstFrame.writeUInt16BE(channel, 0);
  return createLedgerHidFramingSession(firstFrame);
}

describe('ledger HID framing', () => {
  it('round-trips a single-frame APDU response', () => {
    const apdu = Buffer.from('9000', 'hex');
    const encoder = createSession(0x0101);
    const frames = encodeLedgerHidResponse(encoder, apdu);

    expect(frames).toHaveLength(1);
    expect(frames[0]).toHaveLength(PACKET_SIZE);

    const decoder = createSession(0x0101);
    expect(pushLedgerHidFrame(decoder, frames[0] as Buffer)).toStrictEqual(
      apdu,
    );
  });

  it('reassembles an APDU split across multiple frames', () => {
    const apdu = Buffer.alloc(200, 0xab);
    const encoder = createSession(0x0202);
    const frames = encodeLedgerHidResponse(encoder, apdu);

    expect(frames.length).toBeGreaterThan(1);

    const decoder = createSession(0x0202);
    const results = frames.map((frame) => pushLedgerHidFrame(decoder, frame));

    expect(results[results.length - 1]).toStrictEqual(apdu);
    // Only the final frame completes the APDU.
    expect(results.slice(0, -1).every((result) => result === null)).toBe(true);
  });

  it('ignores frames for another channel', () => {
    const encoder = createSession(0x0303);
    const [frame] = encodeLedgerHidResponse(
      encoder,
      Buffer.from('9000', 'hex'),
    );

    const decoder = createSession(0x0404);
    expect(pushLedgerHidFrame(decoder, frame as Buffer)).toBeNull();
  });
});
