import { createTx } from '@ethereumjs/tx';
import type { TypedTransaction, TypedTxData } from '@ethereumjs/tx';
import { publicToAddress, toChecksumAddress } from '@ethereumjs/util';
import {
  TypedMessage,
  SignTypedDataVersion,
  MessageTypes,
} from '@metamask/eth-sig-util';
import type { Keyring } from '@metamask/keyring-utils';
import {
  add0x,
  bytesToHex,
  getChecksumAddress,
  Hex,
  remove0x,
} from '@metamask/utils';
import type {
  EthereumTransactionEIP1559,
  EthereumSignedTx,
  EthereumTransaction,
} from '@trezor/connect-web';
import type OldEthJsTransaction from 'ethereumjs-tx';
import HDKey from 'hdkey';

import { transformTypedData } from './transform-typed-data.js';
import { createErrorFromTrezorResponse } from './trezor-bridge-error.js';
import { TrezorBridge } from './trezor-bridge.js';
import { handleTrezorTransportError } from './trezor-error-handler.js';

const hdPathString = `m/44'/60'/0'/0`;
const SLIP0044TestnetPath = `m/44'/1'/0'/0`;
const legacyMewPath = `m/44'/60'/0'`;

const ALLOWED_HD_PATHS = {
  [hdPathString]: true,
  [legacyMewPath]: true,
  [SLIP0044TestnetPath]: true,
} as const;

const keyringType = 'Trezor Hardware';
const pathBase = 'm';
const MAX_INDEX = 1000;
const DELAY_BETWEEN_POPUPS = 1000;
export const TREZOR_CONNECT_MANIFEST = {
  appName: 'MetaMask',
  email: 'support@metamask.io',
  appUrl: 'https://metamask.io',
};

export type AccountPageEntry = {
  address: Hex;
  balance: number | null;
  index: number;
};

export type AccountPage = AccountPageEntry[];

export type TrezorControllerOptions = {
  hdPath?: string;
  accounts?: Hex[];
  page?: number;
  perPage?: number;
};

export type TrezorControllerState = {
  hdPath: string;
  accounts: Hex[];
  page: number;
  paths: Record<Hex, number>;
  perPage: number;
  unlockedAccount: number;
};

async function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Check if the given transaction is made with ethereumjs-tx or @ethereumjs/tx
 *
 * Transactions built with older versions of ethereumjs-tx have a
 * getChainId method that newer versions do not.
 * Older versions are mutable
 * while newer versions default to being immutable.
 * Expected shape and type
 * of data for v, r and s differ (Buffer (old) vs BN (new)).
 *
 * @param tx
 * @returns Returns `true` if tx is an old-style ethereumjs-tx transaction.
 */
function isOldStyleEthereumjsTx(
  tx: TypedTransaction | OldEthJsTransaction,
): tx is OldEthJsTransaction {
  return typeof (tx as OldEthJsTransaction).getChainId === 'function';
}

function isAddressValidationError(error: unknown): error is Error {
  return (
    error instanceof Error &&
    [
      "signature doesn't match the right address",
      'signature doesnt match the right address',
    ].includes(error.message)
  );
}

export class TrezorKeyring implements Keyring {
  static type: string = keyringType;

  readonly type: string = keyringType;

  accounts: readonly Hex[] = [];

  hdk: HDKey = new HDKey();

  hdPath: string = hdPathString;

  page = 0;

  perPage = 5;

  unlockedAccount = 0;

  paths: Record<string, number> = {};

  bridge: TrezorBridge;

  constructor({ bridge }: { bridge: TrezorBridge }) {
    if (!bridge) {
      throw new Error('Bridge is a required dependency for the keyring');
    }

    this.bridge = bridge;
  }

  /**
   * Gets the model, if known.
   * This may be `undefined` if the model hasn't been loaded yet.
   *
   * @returns
   */
  getModel(): string | undefined {
    return this.bridge.model;
  }

  async init(): Promise<void> {
    return this.bridge.init({
      manifest: TREZOR_CONNECT_MANIFEST,
      lazyLoad: true,
    });
  }

  async destroy(): Promise<void> {
    return this.bridge.dispose();
  }

  async serialize(): Promise<TrezorControllerState> {
    return Promise.resolve({
      hdPath: this.hdPath,
      accounts: this.accounts.slice(),
      page: this.page,
      paths: this.paths,
      perPage: this.perPage,
      unlockedAccount: this.unlockedAccount,
    });
  }

  async deserialize(opts: TrezorControllerOptions): Promise<void> {
    this.hdPath = opts.hdPath ?? hdPathString;
    this.accounts = opts.accounts ?? [];
    this.page = opts.page ?? 0;
    this.perPage = opts.perPage ?? 5;
    return Promise.resolve();
  }

  isUnlocked(): boolean {
    return Boolean(this.hdk?.publicKey);
  }

  async unlock(): Promise<string> {
    if (this.isUnlocked()) {
      return Promise.resolve('already unlocked');
    }

    try {
      const response = await this.bridge.getPublicKey({
        path: this.hdPath,
        coin: 'ETH',
      });
      if (!response.success) {
        throw createErrorFromTrezorResponse(response.payload);
      }

      this.hdk.publicKey = Buffer.from(response.payload.publicKey, 'hex');
      this.hdk.chainCode = Buffer.from(response.payload.chainCode, 'hex');
      return 'just unlocked';
    } catch (error) {
      return handleTrezorTransportError(
        error,
        'Failed to unlock Trezor device',
      );
    }
  }

  setAccountToUnlock(index: number | string): void {
    this.unlockedAccount = parseInt(String(index), 10);
  }

  async addAccounts(numberOfAccounts: number): Promise<Hex[]> {
    return new Promise((resolve, reject) => {
      this.unlock()
        .then((_) => {
          const from = this.unlockedAccount;
          const to = from + numberOfAccounts;
          const newAccounts: Hex[] = [];

          for (let i = from; i < to; i++) {
            const address = this.#addressFromIndex(pathBase, i);
            if (!this.accounts.includes(address)) {
              this.accounts = [...this.accounts, address];
              newAccounts.push(address);
            }
            this.page = 0;
          }
          resolve(newAccounts);
        })
        .catch((e: Error) => {
          reject(e);
        });
    });
  }

  async getFirstPage(): Promise<AccountPage> {
    this.page = 0;
    return this.#getPage(1);
  }

  async getNextPage(): Promise<AccountPage> {
    return this.#getPage(1);
  }

  async getPreviousPage(): Promise<AccountPage> {
    return this.#getPage(-1);
  }

  async #getPage(increment: number): Promise<AccountPage> {
    this.page += increment;

    if (this.page <= 0) {
      this.page = 1;
    }

    return new Promise((resolve, reject) => {
      this.unlock()
        .then((_) => {
          const from = (this.page - 1) * this.perPage;
          const to = from + this.perPage;

          const accounts = [];

          for (let i = from; i < to; i++) {
            const address = this.#addressFromIndex(pathBase, i);
            accounts.push({
              address,
              balance: null,
              index: i,
            });
            this.paths[getChecksumAddress(address)] = i;
          }
          resolve(accounts);
        })
        .catch((e: Error) => {
          reject(e);
        });
    });
  }

  async getAccounts(): Promise<Hex[]> {
    return Promise.resolve(this.accounts.slice());
  }

  removeAccount(address: string): void {
    if (
      !this.accounts.map((a) => a.toLowerCase()).includes(address.toLowerCase())
    ) {
      throw new Error(`Address ${address} not found in this keyring`);
    }

    this.accounts = this.accounts.filter(
      (a) => a.toLowerCase() !== address.toLowerCase(),
    );
  }

  /**
   * Signs a transaction using Trezor.
   *
   * Accepts either an ethereumjs-tx or @ethereumjs/tx transaction, and returns
   * the same type.
   *
   * @param address - Hex string address.
   * @param tx - Instance of either new-style or old-style ethereumjs transaction.
   * @returns The signed transaction, an instance of either new-style or old-style
   * ethereumjs transaction.
   */
  async signTransaction(
    address: Hex,
    tx: TypedTransaction | OldEthJsTransaction,
  ): Promise<TypedTransaction | OldEthJsTransaction> {
    if (isOldStyleEthereumjsTx(tx)) {
      // In this version of ethereumjs-tx we must add the chainId in hex format
      // to the initial v value. The chainId must be included in the serialized
      // transaction which is only communicated to ethereumjs-tx in this
      // value. In newer versions the chainId is communicated via the 'Common'
      // object.
      return this.#signTransaction(
        address,
        // @types/ethereumjs-tx and old ethereumjs-tx versions document
        // this function return value as Buffer, but the actual
        // Transaction._chainId will always be a number.
        // See https://github.com/ethereumjs/ethereumjs-tx/blob/v1.3.7/index.js#L126
        tx.getChainId() as unknown as number,
        tx,
        (payload) => {
          tx.v = Buffer.from(payload.v, 'hex');
          tx.r = Buffer.from(payload.r, 'hex');
          tx.s = Buffer.from(payload.s, 'hex');
          return tx;
        },
      );
    }
    return this.#signTransaction(
      address,
      Number(tx.common.chainId()),
      tx,
      (payload) => {
        // Because tx will be immutable, first get a plain javascript object that
        // represents the transaction. Using txData here as it aligns with the
        // nomenclature of ethereumjs/tx.
        const txData: TypedTxData = tx.toJSON();
        // The createTx utility expects a type to support transactions with a type other than 0
        txData.type = tx.type;
        // The createTx utility expects v,r and s to be hex prefixed
        txData.v = add0x(payload.v);
        txData.r = add0x(payload.r);
        txData.s = add0x(payload.s);
        // Adopt the 'common' option from the original transaction and set the
        // returned object to be frozen if the original is frozen.
        return createTx(txData, {
          common: tx.common,
          freeze: Object.isFrozen(tx),
        });
      },
    );
  }

  /**
   *
   * @param address - Hex string address.
   * @param chainId - Chain ID
   * @param tx - Instance of either new-style or old-style ethereumjs transaction.
   * @param handleSigning - Converts signed transaction
   * to the same new-style or old-style ethereumjs-tx.
   * @returns The signed transaction, an instance of either new-style or old-style
   * ethereumjs transaction.
   */
  async #signTransaction<T extends TypedTransaction | OldEthJsTransaction>(
    address: Hex,
    chainId: number,
    tx: T,
    handleSigning: (tx: EthereumSignedTx) => T,
  ): Promise<T> {
    let transaction: EthereumTransaction | EthereumTransactionEIP1559;
    if (isOldStyleEthereumjsTx(tx)) {
      // legacy transaction from ethereumjs-tx package has no .toJSON() function,
      // so we need to convert to hex-strings manually manually
      transaction = {
        to: this.#normalize(tx.to),
        value: this.#normalize(tx.value),
        data: this.#normalize(tx.data),
        chainId,
        nonce: this.#normalize(tx.nonce),
        gasLimit: this.#normalize(tx.gasLimit),
        gasPrice: this.#normalize(tx.gasPrice),
      };
    } else {
      // new-style transaction from @ethereumjs/tx package
      // we can just copy tx.toJSON() for everything except chainId, which must be a number
      // `@ethereumjs/tx` v10 `toJSON()` adds `yParity`, which v5 did not. Strip
      // it so the payload sent to Trezor stays the same as before.
      // TODO: Check whether `yParity` is safe to send. `@trezor/connect` 9.7.4
      // ignores unknown fields, but `yParity` is not in Trezor's transaction
      // schema.
      const { yParity: _yParity, ...txJson } = tx.toJSON();
      transaction = {
        ...txJson,
        chainId,
        to: this.#normalize(Buffer.from(tx.to?.bytes ?? [])),
      } as EthereumTransaction | EthereumTransactionEIP1559;
    }

    try {
      const status = await this.unlock();
      await wait(status === 'just unlocked' ? DELAY_BETWEEN_POPUPS : 0);
      const response = await this.bridge.ethereumSignTransaction({
        path: this.#pathFromAddress(address),
        transaction,
      });
      if (response.success) {
        const newOrMutatedTx = handleSigning(response.payload);

        const addressSignedWith = getChecksumAddress(
          add0x(newOrMutatedTx.getSenderAddress().toString('hex')),
        );
        const correctAddress = getChecksumAddress(address);
        if (addressSignedWith !== correctAddress) {
          throw new Error("signature doesn't match the right address");
        }

        return newOrMutatedTx;
      }
      throw createErrorFromTrezorResponse(response.payload);
    } catch (error) {
      // Re-throw address validation errors as plain Errors, not hardware errors
      if (isAddressValidationError(error)) {
        throw error;
      }
      return handleTrezorTransportError(
        error,
        'Failed to sign transaction with Trezor device',
      );
    }
  }

  async signMessage(withAccount: Hex, data: string): Promise<string> {
    return this.signPersonalMessage(withAccount, data);
  }

  // For personal_sign, we need to prefix the message:
  async signPersonalMessage(
    withAccount: Hex,
    message: string,
  ): Promise<string> {
    try {
      const status = await this.unlock();
      // This is necessary to avoid popup collision
      // between the unlock & sign trezor popups
      await wait(status === 'just unlocked' ? DELAY_BETWEEN_POPUPS : 0);
      const response = await this.bridge.ethereumSignMessage({
        path: this.#pathFromAddress(withAccount),
        message: remove0x(message),
        hex: true,
      });

      if (!response.success) {
        throw createErrorFromTrezorResponse(response.payload);
      }

      if (response.payload.address !== getChecksumAddress(withAccount)) {
        throw new Error('signature doesnt match the right address');
      }

      return `0x${response.payload.signature}`;
    } catch (error) {
      // Re-throw address validation errors as plain Errors, not hardware errors
      if (isAddressValidationError(error)) {
        throw error;
      }
      return handleTrezorTransportError(
        error,
        'Failed to sign personal message with Trezor device',
      );
    }
  }

  // EIP-712 Sign Typed Data
  async signTypedData<
    Version extends SignTypedDataVersion.V3 | SignTypedDataVersion.V4,
    Types extends MessageTypes,
    Options extends { version?: Version },
  >(
    address: Hex,
    data: TypedMessage<Types>,
    options?: Options,
  ): Promise<string> {
    const { version } = options ?? { version: SignTypedDataVersion.V4 };

    if (version !== SignTypedDataVersion.V4) {
      throw new Error(
        'Trezor: Only version 4 of typed data signing is supported',
      );
    }

    const dataWithHashes = transformTypedData(data);

    try {
      // set default values for signTypedData
      // Trezor is stricter than @metamask/eth-sig-util in what it accepts
      const {
        types,
        message = {},
        domain = {},
        primaryType,
        // snake_case since Trezor uses Protobuf naming conventions here
        domain_separator_hash, // eslint-disable-line camelcase
        message_hash, // eslint-disable-line camelcase
      } = dataWithHashes;

      // This is necessary to avoid popup collision
      // between the unlock & sign trezor popups
      const status = await this.unlock();
      await wait(status === 'just unlocked' ? DELAY_BETWEEN_POPUPS : 0);

      const response = await this.bridge.ethereumSignTypedData({
        path: this.#pathFromAddress(address),
        data: {
          types: { ...types, EIP712Domain: types.EIP712Domain ?? [] },
          message,
          // eth-sig-util types `domain.salt` as a `Uint8Array` view, while
          // Trezor expects a raw `ArrayBuffer`; the value passes through
          // unchanged.
          domain: domain as { salt?: string | ArrayBuffer },
          primaryType,
        },
        metamask_v4_compat: true,
        // Trezor 1 only supports blindly signing hashes
        domain_separator_hash, // eslint-disable-line camelcase
        message_hash: message_hash ?? '', // eslint-disable-line camelcase
      });

      if (!response.success) {
        throw createErrorFromTrezorResponse(response.payload);
      }

      if (getChecksumAddress(address) !== response.payload.address) {
        throw new Error('signature doesnt match the right address');
      }
      return response.payload.signature;
    } catch (error) {
      // Re-throw address validation errors as plain Errors, not hardware errors
      if (isAddressValidationError(error)) {
        throw error;
      }
      return handleTrezorTransportError(
        error,
        'Failed to sign typed data with Trezor device',
      );
    }
  }

  forgetDevice(): void {
    this.accounts = [];
    this.hdk = new HDKey();
    this.page = 0;
    this.unlockedAccount = 0;
    this.paths = {};
  }

  /**
   * Set the HD path to be used by the keyring. Only known supported HD paths are allowed.
   *
   * If the given HD path is already the current HD path, nothing happens. Otherwise the new HD
   * path is set, and the wallet state is completely reset.
   *
   * @throws {Error] Throws if the HD path is not supported.
   *
   * @param hdPath - The HD path to set.
   */
  setHdPath(hdPath: keyof typeof ALLOWED_HD_PATHS): void {
    if (!ALLOWED_HD_PATHS[hdPath]) {
      throw new Error(
        `The setHdPath method does not support setting HD Path to ${hdPath}`,
      );
    }

    // Reset HDKey if the path changes
    if (this.hdPath !== hdPath) {
      this.hdk = new HDKey();
      this.accounts = [];
      this.page = 0;
      this.perPage = 5;
      this.unlockedAccount = 0;
      this.paths = {};
    }
    this.hdPath = hdPath;
  }

  #normalize(buf: Buffer): string {
    return bytesToHex(buf);
  }

  /**
   * Derive an address at a specific index using the HDKey.
   *
   * @param basePath - The base derivation path (e.g., 'm').
   * @param i - The derivation index.
   * @returns The checksummed address.
   */
  #addressFromIndex(basePath: string, i: number): Hex {
    const dkey = this.hdk.derive(`${basePath}/${i}`);
    const address = bytesToHex(publicToAddress(dkey.publicKey, true));
    return toChecksumAddress(address);
  }

  /**
   * Get the account index for a given address.
   *
   * This method first checks the `paths` map, and if not found, derives
   * addresses up to MAX_INDEX to find the matching index.
   *
   * @param address - The account address.
   * @returns The account index.
   * @throws If the address is not found.
   */
  getIndexForAddress(address: Hex): number {
    const checksummedAddress = getChecksumAddress(address);
    let index = this.paths[checksummedAddress];

    if (typeof index === 'undefined') {
      for (let i = 0; i < MAX_INDEX; i++) {
        if (checksummedAddress === this.#addressFromIndex(pathBase, i)) {
          index = i;
          break;
        }
      }
    }

    if (typeof index === 'undefined') {
      throw new Error('Unknown address');
    }

    return index;
  }

  #pathFromAddress(address: Hex): string {
    const index = this.getIndexForAddress(address);
    return `${this.hdPath}/${index}`;
  }
}
