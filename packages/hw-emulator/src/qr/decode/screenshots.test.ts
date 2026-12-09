/* eslint-disable n/no-sync -- synchronous zlib/fs is acceptable in test fixtures. */
/* eslint-disable no-bitwise -- CRC-32 and pixel packing in the PNG fixture require bitwise ops. */

import { BASE_SYNTHESIZE_OPTIONS } from '../../../tests/qr-helpers';
import { encodeToFragments } from '../codec/encoder';
import { buildCryptoAccountUR, buildCryptoHDKeyUR } from '../core/ur-synth';
import { PNG_SIGNATURE, pngChunk, renderQrPng } from '../render/png';
import {
  decodePngToRgb,
  decodeQrImage,
  decodeQrScreenshots,
} from './screenshots';

const PNG_SIGNATURE_LEN = PNG_SIGNATURE.length;

describe('QR screenshot decoder', () => {
  describe('decodeQrImage', () => {
    it('decodes a rendered single-frame PNG back to its fragment string', async () => {
      const ur = buildCryptoHDKeyUR({
        ...BASE_SYNTHESIZE_OPTIONS,
        pairMode: 'crypto-hdkey',
      });
      const fragment = encodeToFragments(ur, 10_000)[0] as string;
      const png = renderQrPng(fragment);
      const decoded = await decodeQrImage(png);
      expect(decoded).toBe(fragment.toUpperCase());
    });

    it('returns null for a PNG with no QR code', async () => {
      // A valid PNG structure (grayscale) that is all-white: no QR decodable.
      const { deflateSync } = await import('node:zlib');
      const size = 32;
      const scanlines = Buffer.concat(
        Array.from({ length: size }, () =>
          Buffer.concat([Buffer.from([0]), Buffer.alloc(size, 255)]),
        ),
      );
      const ihdr = Buffer.alloc(13);
      ihdr.writeUInt32BE(size, 0);
      ihdr.writeUInt32BE(size, 4);
      ihdr[8] = 8;
      ihdr[9] = 0;
      const blankPng = Buffer.concat([
        PNG_SIGNATURE,
        pngChunk('IHDR', ihdr),
        pngChunk('IDAT', deflateSync(scanlines)),
        pngChunk('IEND', Buffer.alloc(0)),
      ]);
      const decoded = await decodeQrImage(blankPng);
      expect(decoded).toBeNull();
    });
  });

  describe('decodePngToRgb', () => {
    it('throws on a malformed (non-PNG) buffer', () => {
      const junk = Buffer.from('not a png at all, just random text');
      expect(() => decodePngToRgb(junk)).toThrow(/not a png/iu);
    });

    it('round-trips a rendered PNG into width/height/data', () => {
      const ur = buildCryptoHDKeyUR({
        ...BASE_SYNTHESIZE_OPTIONS,
        pairMode: 'crypto-hdkey',
      });
      const fragment = encodeToFragments(ur, 10_000)[0] as string;
      const png = renderQrPng(fragment);
      const { width, height, data } = decodePngToRgb(png);
      expect(width).toBeGreaterThan(0);
      expect(height).toBeGreaterThan(0);
      expect(width).toBe(height);
      expect(data).toHaveLength(width * height);
    });

    it('throws on a truncated PNG whose last chunk extends past the buffer', () => {
      const ur = buildCryptoHDKeyUR({
        ...BASE_SYNTHESIZE_OPTIONS,
        pairMode: 'crypto-hdkey',
      });
      const fragment = encodeToFragments(ur, 10_000)[0] as string;
      const png = renderQrPng(fragment);
      // Cut 2 bytes off the trailing IEND chunk: its 8-byte header survives,
      // but the chunk's trailing CRC no longer fits in the buffer.
      const truncated = png.subarray(0, png.length - 2);
      expect(() => decodePngToRgb(truncated)).toThrow(
        /corrupt png: .* extends past end of buffer/iu,
      );
    });

    it('throws on a truncated chunk header', () => {
      const ur = buildCryptoHDKeyUR({
        ...BASE_SYNTHESIZE_OPTIONS,
        pairMode: 'crypto-hdkey',
      });
      const fragment = encodeToFragments(ur, 10_000)[0] as string;
      const png = renderQrPng(fragment);
      // Keep the signature plus only 4 bytes of the next chunk header (the
      // length prefix) — not enough for length + type.
      const truncated = png.subarray(0, PNG_SIGNATURE_LEN + 4);
      expect(() => decodePngToRgb(truncated)).toThrow(
        /corrupt png: truncated chunk header/iu,
      );
    });

    it('throws on a chunk CRC mismatch', () => {
      const ur = buildCryptoHDKeyUR({
        ...BASE_SYNTHESIZE_OPTIONS,
        pairMode: 'crypto-hdkey',
      });
      const fragment = encodeToFragments(ur, 10_000)[0] as string;
      const png = Buffer.from(renderQrPng(fragment));
      // The file ends with IEND's 4-byte CRC; corrupt its last byte.
      png[png.length - 1] = (png[png.length - 1] as number) ^ 0xff;
      expect(() => decodePngToRgb(png)).toThrow(
        /corrupt png: crc mismatch in 'iend'/iu,
      );
    });

    it('throws on a truncated IDAT stream that inflates short', async () => {
      const { deflateSync } = await import('node:zlib');
      const size = 32;
      const rowCount = 10; // IHDR declares 32 rows but only 10 are supplied.
      const scanlines = Buffer.concat(
        Array.from({ length: rowCount }, () =>
          Buffer.concat([Buffer.from([0]), Buffer.alloc(size, 255)]),
        ),
      );
      const ihdr = Buffer.alloc(13);
      ihdr.writeUInt32BE(size, 0);
      ihdr.writeUInt32BE(size, 4);
      ihdr[8] = 8;
      ihdr[9] = 0;
      const truncatedIdatPng = Buffer.concat([
        PNG_SIGNATURE,
        pngChunk('IHDR', ihdr),
        pngChunk('IDAT', deflateSync(scanlines)),
        pngChunk('IEND', Buffer.alloc(0)),
      ]);
      expect(() => decodePngToRgb(truncatedIdatPng)).toThrow(
        /corrupt png: inflated idat/iu,
      );
    });
  });

  describe('decodeQrScreenshots', () => {
    it('reconstructs a multi-fragment UR from a sequence of rendered PNGs', async () => {
      const ur = buildCryptoAccountUR(BASE_SYNTHESIZE_OPTIONS);
      const fragments = encodeToFragments(ur, 50);
      expect(fragments.length).toBeGreaterThan(1);

      const pngs = fragments.map((fragment) => renderQrPng(fragment));
      const decoded = await decodeQrScreenshots(pngs);
      expect(decoded).toStrictEqual(ur);
    });

    it('reconstructs the UR regardless of screenshot order', async () => {
      const ur = buildCryptoAccountUR(BASE_SYNTHESIZE_OPTIONS);
      const fragments = encodeToFragments(ur, 50);
      const pngs = fragments.map((fragment) => renderQrPng(fragment));
      // Reverse the frame order (fountain decoding is order-independent).
      const decoded = await decodeQrScreenshots([...pngs].reverse());
      expect(decoded).toStrictEqual(ur);
    });

    it('accepts a mix of decodable and non-decodable frames', async () => {
      const ur = buildCryptoAccountUR(BASE_SYNTHESIZE_OPTIONS);
      const fragments = encodeToFragments(ur, 50);
      const pngs = fragments.map((fragment) => renderQrPng(fragment));
      // Inject a blank (non-QR) frame in the middle; the decoder skips nulls.
      const blank = renderQrPng('no-qr-here-just-text-padding');
      pngs.splice(Math.floor(pngs.length / 2), 0, blank);
      const decoded = await decodeQrScreenshots(pngs);
      expect(decoded).toStrictEqual(ur);
    });

    it('surfaces rejected invalid fragments through the onLog debug sink', async () => {
      const ur = buildCryptoAccountUR(BASE_SYNTHESIZE_OPTIONS);
      const fragments = encodeToFragments(ur, 50);
      const pngs = fragments.map((fragment) => renderQrPng(fragment));
      // A QR that is not a valid BC-UR fragment: tolerated, but logged.
      const invalid = renderQrPng('no-qr-here-just-text-padding');
      const logs: string[] = [];
      const decoded = await decodeQrScreenshots([invalid, ...pngs], {
        onLog: (message) => {
          logs.push(message);
        },
      });
      expect(decoded).toStrictEqual(ur);
      expect(logs.length).toBeGreaterThan(0);
      expect(logs[0]).toMatch(/rejected invalid bc-ur fragment/iu);
    });

    it('throws when the screenshots are insufficient to reconstruct the UR', async () => {
      const ur = buildCryptoAccountUR(BASE_SYNTHESIZE_OPTIONS);
      const fragments = encodeToFragments(ur, 50);
      // Provide only the first frame of a multi-fragment UR.
      const partial = [renderQrPng(fragments[0] as string)];
      await expect(decodeQrScreenshots(partial)).rejects.toThrow(
        /incomplete/iu,
      );
    });
  });
});
