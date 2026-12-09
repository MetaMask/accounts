import type { DeviceInteraction, HardwareWalletEmulator } from '../types';
import { decodeFragments } from './codec/decoder';
import { encodeToFragments } from './codec/encoder';
import {
  QR_EMULATOR_ACCOUNT_DERIVATION_PATH,
  QR_EMULATOR_CHILDREN_PATH,
  QR_EMULATOR_DEFAULT_XFP,
  QR_EMULATOR_SEED,
} from './constants';
import { signRequest } from './core/signer';
import { DEFAULT_DESCRIPTOR_COUNT, synthesizeAccountUR } from './core/ur-synth';
import type {
  QrPairMode,
  SerializedUR,
  SynthesizeOptions,
} from './core/ur-synth';
import { decodeQrImage, decodeQrScreenshots } from './decode/screenshots';
import type { DecodeQrScreenshotsOptions } from './decode/screenshots';
import { renderQrPng } from './render/png';
import { renderUrToY4m } from './render/y4m';
import type { Y4mRenderOptions } from './render/y4m';

/**
 * Scan-request type discriminator, mirroring `QrScanRequestType` from
 * `@metamask/eth-qr-keyring` without a runtime dependency on it.
 */
export const QrScanRequestType = {
  Pair: 'pair',
  Sign: 'sign',
} as const;

/** A signature scan request payload. */
export type QrSignatureRequest = {
  requestId: string;
  payload: SerializedUR;
  requestTitle?: string;
  requestDescription?: string;
};

/**
 * A scan request — either a pairing or a signature request. Structurally
 * compatible with `QrScanRequest` from `@metamask/eth-qr-keyring`.
 */
export type QrScanRequest = {
  type: (typeof QrScanRequestType)[keyof typeof QrScanRequestType];
  request?: QrSignatureRequest;
};

/**
 * Bridge contract the QR keyring calls into. Structurally compatible with
 * `QrKeyringBridge` from `@metamask/eth-qr-keyring`.
 */
export type QrKeyringBridge = {
  requestScan: (request: QrScanRequest) => Promise<SerializedUR>;
};

/** Options for constructing a {@link QrEmulator} via the factory. */
export type QrEmulatorOptions = {
  /** BIP-39 mnemonic seed (defaults to {@link QR_EMULATOR_SEED}). */
  seed?: string;
  /** Human-readable device name (defaults to `'Keystone Test'`). */
  deviceName?: string;
  /** Device fingerprint, hex (defaults to {@link QR_EMULATOR_DEFAULT_XFP}). */
  xfp?: string;
  /** Full account derivation path (defaults to `m/44'/60'/0'`). */
  derivationPath?: string;
  /** Children path within the account (defaults to `0/*`). */
  childrenPath?: string;
  /** Pairing mode (defaults to `'crypto-account'`). */
  pairMode?: QrPairMode;
  /** Number of address descriptors in `crypto-account` mode (defaults to 5). */
  descriptorCount?: number;
};

const DEFAULT_DEVICE_NAME = 'Keystone Test';

/**
 * QR hardware wallet emulator: deterministic seed, Keystone-style BC-UR pairing
 * URs, and real ECDSA signing. Implements both {@link HardwareWalletEmulator}
 * and {@link QrKeyringBridge} (so a real `QrKeyring` can be wired to it).
 */
export class QrEmulator implements HardwareWalletEmulator, QrKeyringBridge {
  readonly #options: Required<QrEmulatorOptions>;

  #running = false;

  #rejectNext = false;

  #rejectNextRequestId: string | undefined;

  constructor(options: QrEmulatorOptions = {}) {
    this.#options = {
      seed: options.seed ?? QR_EMULATOR_SEED,
      deviceName: options.deviceName ?? DEFAULT_DEVICE_NAME,
      xfp: options.xfp ?? QR_EMULATOR_DEFAULT_XFP,
      derivationPath:
        options.derivationPath ?? QR_EMULATOR_ACCOUNT_DERIVATION_PATH,
      childrenPath: options.childrenPath ?? QR_EMULATOR_CHILDREN_PATH,
      pairMode: options.pairMode ?? 'crypto-account',
      descriptorCount: options.descriptorCount ?? DEFAULT_DESCRIPTOR_COUNT,
    };
  }

  /**
   * The resolved mnemonic seed.
   *
   * @returns The mnemonic seed string.
   */
  get seed(): string {
    return this.#options.seed;
  }

  /**
   * The resolved pairing mode.
   *
   * @returns The pair mode.
   */
  get pairMode(): QrPairMode {
    return this.#options.pairMode;
  }

  #synthOptions(): SynthesizeOptions {
    return {
      seed: this.#options.seed,
      accountPath: this.#options.derivationPath,
      childrenPath: this.#options.childrenPath,
      xfp: this.#options.xfp,
      deviceName: this.#options.deviceName,
      pairMode: this.#options.pairMode,
      descriptorCount: this.#options.descriptorCount,
    };
  }

  // ── HardwareWalletEmulator ──────────────────────────────────────────────

  /** Start the emulator (no process to spawn). */
  async start(): Promise<void> {
    this.#running = true;
  }

  /** Stop the emulator (ffmpeg handles are scoped per-render). */
  async stop(): Promise<void> {
    this.#running = false;
  }

  /**
   * Whether the emulator is running.
   *
   * @returns `true` if started and not stopped.
   */
  isRunning(): boolean {
    return this.#running;
  }

  /**
   * Device interaction shim: toggles the reject flag consumed by the next sign
   * request.
   *
   * @returns The device interaction.
   */
  getInteraction(): DeviceInteraction {
    return {
      approveTransaction: async (): Promise<void> => {
        await this.approveTransaction();
      },
      approveSigning: async (): Promise<void> => {
        await this.approveTransaction();
      },
      rejectTransaction: async (): Promise<void> => {
        await this.rejectTransaction();
      },
      navigateToMainMenu: async (): Promise<void> => {
        // No device screen to navigate; intentional no-op.
      },
    };
  }

  /** Pre-approve the next sign request, clearing any armed rejection. */
  async approveTransaction(): Promise<void> {
    this.#rejectNext = false;
    this.#rejectNextRequestId = undefined;
  }

  /** Alias for {@link approveTransaction}. */
  async approveSigning(): Promise<void> {
    await this.approveTransaction();
  }

  /**
   * Pre-reject the next sign request. With a `requestId`, the rejection stays
   * armed until that exact request arrives; requests with another id (or none)
   * are signed normally.
   *
   * @param requestId - Optional request id to target the rejection at.
   */
  async rejectTransaction(requestId?: string): Promise<void> {
    this.#rejectNext = true;
    this.#rejectNextRequestId = requestId;
  }

  #consumeRejection(requestId: string | undefined): boolean {
    if (!this.#rejectNext) {
      return false;
    }
    if (
      this.#rejectNextRequestId !== undefined &&
      this.#rejectNextRequestId !== requestId
    ) {
      // Armed for a different (or unknown) request id; leave it armed.
      return false;
    }
    this.#rejectNext = false;
    this.#rejectNextRequestId = undefined;
    return true;
  }

  /** No-op: the QR emulator has no device screen. */
  async navigateToMainMenu(): Promise<void> {
    // Intentional no-op.
  }

  // ── QrKeyringBridge ─────────────────────────────────────────────────────

  /**
   * Route a scan request from the QR keyring by type.
   *
   * @param req - The scan request (pair or sign).
   * @returns The resulting SerializedUR.
   */
  async requestScan(req: QrScanRequest): Promise<SerializedUR> {
    switch (req.type) {
      case QrScanRequestType.Pair:
        return this.getAccountUR();
      case QrScanRequestType.Sign:
        if (!req.request) {
          throw new Error('Sign request missing payload');
        }
        if (this.#consumeRejection(req.request.requestId)) {
          throw new Error('Sign request rejected by emulator');
        }
        return this.handleSignRequest(req.request.payload);
      default:
        throw new Error(`Unknown scan request type: ${String(req.type)}`);
    }
  }

  // ── UR production ───────────────────────────────────────────────────────

  /**
   * Produce the pairing SerializedUR.
   *
   * @returns The `crypto-account` or `crypto-hdkey` SerializedUR.
   */
  getAccountUR(): SerializedUR {
    return synthesizeAccountUR(this.#synthOptions());
  }

  /**
   * Sign an `eth-sign-request` SerializedUR with the derived key. An armed
   * rejection makes this throw (see {@link rejectTransaction}).
   *
   * @param ur - The `eth-sign-request` SerializedUR.
   * @returns The `eth-signature` SerializedUR.
   * @throws If a rejection is armed.
   */
  async handleSignRequest(ur: SerializedUR): Promise<SerializedUR> {
    if (this.#consumeRejection(undefined)) {
      throw new Error('Sign request rejected by emulator');
    }
    return signRequest(ur, { seed: this.#options.seed });
  }

  // ── QR rendering (test driver) ──────────────────────────────────────────

  /**
   * Render a SerializedUR to an animated Y4M file via ffmpeg.
   *
   * @param ur - The SerializedUR to animate.
   * @param opts - Render options (`outputPath` required).
   * @returns The output path.
   */
  async renderToY4m(ur: SerializedUR, opts: Y4mRenderOptions): Promise<string> {
    return renderUrToY4m(ur, opts);
  }

  /**
   * Render a SerializedUR that fits in a single BC-UR fragment as a QR PNG.
   *
   * @param ur - The SerializedUR to render.
   * @returns A PNG Buffer.
   * @throws If the UR encodes to more than one fragment (use
   * {@link renderToY4m}).
   */
  async renderToPng(ur: SerializedUR): Promise<Buffer> {
    const fragments = encodeToFragments(ur);
    if (fragments.length !== 1) {
      throw new Error(
        `renderToPng requires a UR that fits in a single BC-UR fragment, but it encodes to ${String(fragments.length)} fragments; use renderToY4m for animated multi-fragment QRs`,
      );
    }
    return renderQrPng(fragments[0] as string);
  }

  // ── QR decoding (test driver) ───────────────────────────────────────────

  /**
   * Decode QR-code PNG screenshots into the original SerializedUR (fragments
   * may arrive in any order).
   *
   * @param pathsOrBuffers - PNG file paths or buffers.
   * @param options - Optional decoding options (e.g. a debug `onLog` sink).
   * @returns The reconstructed SerializedUR.
   */
  async decodeQrScreenshots(
    pathsOrBuffers: (string | Buffer)[],
    options: DecodeQrScreenshotsOptions = {},
  ): Promise<SerializedUR> {
    return decodeQrScreenshots(pathsOrBuffers, options);
  }

  /**
   * Decode a single QR PNG buffer into its fragment string.
   *
   * @param png - A PNG buffer.
   * @returns The fragment string, or `null` if no QR was found.
   */
  async decodeQrImage(png: Buffer): Promise<string | null> {
    return decodeQrImage(png);
  }

  // ── Convenience ─────────────────────────────────────────────────────────

  /**
   * Return this emulator typed as a {@link QrKeyringBridge}, for wiring
   * directly into a real `QrKeyring`.
   *
   * @returns This instance as a QrKeyringBridge.
   */
  asBridge(): QrKeyringBridge {
    return this;
  }

  /**
   * Reconstruct a SerializedUR from fragments. Named distinctly so it does not
   * shadow the free function from `./codec/decoder` it delegates to.
   *
   * @param fragments - BC-UR fragment strings.
   * @returns The reconstructed SerializedUR.
   */
  reconstructFromFragments(fragments: string[]): SerializedUR {
    return decodeFragments(fragments);
  }
}
