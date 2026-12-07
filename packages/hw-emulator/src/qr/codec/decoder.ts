/* eslint-disable no-restricted-globals -- Buffer is required for the reconstructed CBOR. */

import { UrDecoder } from '@qntx/ur';

import type { SerializedUR } from '../core/ur-synth';

/**
 * Normalise a fragment string to lowercase. BC-UR fragments are
 * case-insensitive at the encoding layer, but MetaMask uppercases the rendered
 * QR value (see `player.js`), so decoded fragments from a real screenshot are
 * uppercase. Normalising here keeps the decoder agnostic to that.
 *
 * @param part - A BC-UR fragment string.
 * @returns The lowercased fragment.
 */
function normalizePart(part: string): string {
  return part.toLowerCase();
}

/**
 * Accumulator for BC-UR fountain fragments. Accepts fragments in any order and
 * exposes completion state.
 */
export class FragmentDecoder {
  readonly #decoder: UrDecoder;

  constructor() {
    this.#decoder = new UrDecoder();
  }

  /**
   * Feed a single fragment to the fountain decoder.
   *
   * @param part - A BC-UR fragment string (any case).
   * @returns `true` if the fragment was accepted as new information.
   * @throws If the fragment is rejected as invalid for this session.
   */
  receivePart(part: string): boolean {
    const result = this.#decoder.receive(normalizePart(part));
    if (result.status === 'rejected' || result.status === 'fatal') {
      throw result.error;
    }
    return result.status === 'accepted';
  }

  /**
   * Whether decoding has finished, successfully or not.
   *
   * @returns `true` once the decoder is in a terminal state.
   */
  isComplete(): boolean {
    const { phase } = this.#decoder.state;
    return phase === 'complete' || phase === 'failed';
  }

  /**
   * Whether decoding completed successfully.
   *
   * @returns `true` if decoding succeeded.
   */
  isSuccess(): boolean {
    return this.#decoder.state.phase === 'complete';
  }

  /**
   * Estimated completion in the range [0, 1].
   *
   * @returns The completion fraction.
   */
  getProgress(): number {
    return this.#decoder.progress.ratio;
  }

  /**
   * Reconstruct the SerializedUR once complete.
   *
   * @returns The reconstructed SerializedUR.
   * @throws If decoding is not yet complete or failed.
   */
  resultUR(): SerializedUR {
    const { state } = this.#decoder;
    if (state.phase !== 'complete') {
      throw new Error(
        state.phase === 'failed'
          ? 'BC-UR decoding failed: fragments complete but reconstruction failed'
          : 'BC-UR decoding failed: not yet complete',
      );
    }
    return {
      type: state.value.type,
      cbor: Buffer.from(state.value.message).toString('hex'),
    };
  }
}

/**
 * Decode a list of BC-UR fragments (in any order) into a SerializedUR.
 *
 * @param parts - Fragment strings.
 * @returns The reconstructed SerializedUR.
 * @throws If the fragments are insufficient or invalid.
 */
export function decodeFragments(parts: string[]): SerializedUR {
  const decoder = new FragmentDecoder();
  for (const part of parts) {
    decoder.receivePart(part);
  }
  if (!decoder.isComplete()) {
    throw new Error(
      'BC-UR decoding incomplete: insufficient or invalid fragments',
    );
  }
  if (!decoder.isSuccess()) {
    throw new Error('BC-UR decoding failed: reconstruction error');
  }
  return decoder.resultUR();
}
