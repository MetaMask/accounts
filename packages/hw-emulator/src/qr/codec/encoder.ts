/* eslint-disable no-restricted-globals -- Buffer is required for UR reconstruction. */

import { parseUrType, UrEncoder } from '@qntx/ur';

import { QR_FRAGMENT_SIZE } from '../constants';
import type { SerializedUR } from '../core/ur-synth';

/**
 * A UR value in the shape the BC-UR registry expects: a type token plus the
 * CBOR-encoded message.
 */
export type RegistryUR = {
  /** The UR type token (e.g. `crypto-hdkey`). */
  type: string;
  /** The CBOR-encoded message bytes. */
  cbor: Buffer;
};

/**
 * Build a fountain encoder for a SerializedUR.
 *
 * @param ur - The SerializedUR (type + hex cbor).
 * @param fragmentSize - Maximum fragment length in bytes.
 * @returns The encoder.
 */
function createUrEncoder(ur: SerializedUR, fragmentSize: number): UrEncoder {
  return new UrEncoder(parseUrType(ur.type), Buffer.from(ur.cbor, 'hex'), {
    maxFragmentLength: fragmentSize,
  });
}

/**
 * Pull the next fragment from an encoder.
 *
 * @param encoder - The encoder to advance.
 * @returns The next fragment string.
 * @throws If the encoder has run out of sequence numbers.
 */
function nextFragment(encoder: UrEncoder): string {
  const { done, value } = encoder.next();
  if (done) {
    throw new Error('BC-UR encoder exhausted');
  }
  return value;
}

/**
 * Reconstruct a registry-compatible UR from a SerializedUR.
 *
 * @param ur - The SerializedUR (type + hex cbor).
 * @returns A UR value with the type and CBOR message.
 */
export function toRegistryUR(ur: SerializedUR): RegistryUR {
  return { type: ur.type, cbor: Buffer.from(ur.cbor, 'hex') };
}

/**
 * Encode a SerializedUR into the complete list of BC-UR fountain fragments.
 *
 * @param ur - The SerializedUR to encode.
 * @param fragmentSize - Maximum fragment length in bytes (defaults to
 * `QR_FRAGMENT_SIZE`, mirroring MetaMask's `player.js`).
 * @returns The ordered list of fragment strings (`ur:<type>/...`).
 */
export function encodeToFragments(
  ur: SerializedUR,
  fragmentSize: number = QR_FRAGMENT_SIZE,
): string[] {
  const encoder = createUrEncoder(ur, fragmentSize);
  return Array.from({ length: encoder.fragmentCount }, () =>
    nextFragment(encoder),
  );
}

/**
 * Build a stateful BC-UR encoder that yields one fragment at a time, mirroring
 * the way MetaMask's `player.js` animates a sign-request QR.
 *
 * @param ur - The SerializedUR to encode.
 * @param fragmentSize - Maximum fragment length in bytes.
 * @returns An object with a `nextPart()` method.
 */
export function createEncoder(
  ur: SerializedUR,
  fragmentSize: number = QR_FRAGMENT_SIZE,
): {
  nextPart: () => string;
  fragmentsLength: number;
} {
  const encoder = createUrEncoder(ur, fragmentSize);
  return {
    nextPart: () => nextFragment(encoder),
    fragmentsLength: encoder.fragmentCount,
  };
}
