import {
  array,
  boolean,
  exactOptional,
  literal,
  nonempty,
  object,
  partial,
  union,
} from '@metamask/superstruct';
import type { Infer } from '@metamask/superstruct';

import { CaipChainIdStruct } from '../../api/caip';
import {
  ExportPrivateKeyFormatStruct,
  ImportPrivateKeyFormatStruct,
} from './private-key';

/**
 * Named versions of the Keyring API.
 *
 * Keyrings declare their API version via {@link KeyringCapabilities.version}.
 * When omitted, the keyring is assumed to be `V1`.
 */
export const KeyringVersion = {
  /**
   * Initial version of the Keyring API.
   */
  V1: 1,

  /**
   * Version 2 of the Keyring API, which introduces `keyring_deleteAccounts`.
   */
  V2: 2,
} as const;

/**
 * Struct for {@link KeyringCapabilities}.
 */
export const KeyringCapabilitiesStruct = object({
  /**
   * List of CAIP-2 chain IDs that this keyring supports.
   */
  scopes: nonempty(array(CaipChainIdStruct)),
  /**
   * Version of the Keyring API that this keyring implements.
   *
   * When omitted, the keyring is assumed to be `KeyringVersion.V1`.
   * See {@link KeyringVersion} for available versions.
   */
  version: exactOptional(
    union([literal(KeyringVersion.V1), literal(KeyringVersion.V2)]),
  ),
  /**
   * BIP-44 capabilities supported by this keyring.
   */
  bip44: exactOptional(
    object({
      /**
       * Whether the keyring supports deriving accounts from a specific BIP-44 path.
       */
      derivePath: exactOptional(boolean()),
      /**
       * Whether the keyring supports deriving accounts from a BIP-44 account index.
       */
      deriveIndex: exactOptional(boolean()),
      /**
       * Whether the keyring supports deriving accounts from a range of BIP-44 account indices.
       */
      deriveIndexRange: exactOptional(boolean()),
      /**
       * Whether the keyring supports BIP-44 account discovery.
       */
      discover: exactOptional(boolean()),
    }),
  ),
  /**
   * Address capabilities supported by this keyring.
   */
  address: exactOptional(
    object({
      /**
       * Whether the keyring supports importing watch-only accounts by
       * address.
       */
      import: boolean(),
    }),
  ),
  /**
   * Private key capabilities supported by this keyring.
   */
  privateKey: exactOptional(
    object({
      /**
       * List of supported formats for importing private keys.
       */
      importFormats: exactOptional(array(ImportPrivateKeyFormatStruct)),
      /**
       * List of supported formats for exporting private keys.
       */
      exportFormats: exactOptional(array(ExportPrivateKeyFormatStruct)),
    }),
  ),
  /**
   * Indicates which Keyring methods accept non-standard options.
   *
   * When a method is set to `true`, it signals that the keyring implementation
   * accepts custom options for that method, different from the standard API.
   * This is a workaround for keyrings with very specific requirements.
   */
  custom: exactOptional(
    partial(
      object({
        createAccounts: boolean(),
      }),
    ),
  ),
  /**
   * Snap-specific capabilities supported by this keyring.
   *
   * Each flag maps to a Snap keyring RPC method that the Snap implements.
   */
  snap: exactOptional(
    object({
      /**
       * Asset-related capabilities.
       */
      assets: exactOptional(
        object({
          /**
           * Whether the keyring supports getting account assets
           * (`keyring_getAccountAssets`).
           */
          metadata: exactOptional(boolean()),
          /**
           * Whether the keyring supports getting account balances
           * (`keyring_getAccountBalances`).
           */
          balances: exactOptional(boolean()),
        }),
      ),
      /**
       * Whether the keyring supports getting account transactions
       * (`keyring_getAccountTransactions`).
       */
      transactions: exactOptional(boolean()),
      /**
       * Whether the keyring supports receiving selected accounts notifications
       * (`keyring_setSelectedAccounts`).
       */
      selectedAccounts: exactOptional(boolean()),
      /**
       * Whether the keyring supports resolving the account address to use for
       * routing a signing request (`keyring_resolveAccountAddress`).
       */
      resolveAccountAddress: exactOptional(boolean()),
    }),
  ),
});

/**
 * Type representing the capabilities supported by a keyring.
 *
 * @example
 * ```ts
 * const capabilities: KeyringCapabilities = {
 *   scopes: ['bip122:_'],
 *   bip44: {
 *     derivePath: true,
 *     deriveIndex: true,
 *     deriveIndexRange: true,
 *     discover: true,
 *   },
 *   privateKey: {
 *     importFormats: [
 *       { encoding: 'base58', type: 'bip122:p2sh' },
 *       { encoding: 'base58', type: 'bip122:p2tr' },
 *       { encoding: 'base58', type: 'bip122:p2pkh' },
 *       { encoding: 'base58', type: 'bip122:p2wpkh' },
 *     ],
 *     exportFormats: [
 *       { encoding: 'base58' },
 *       { encoding: 'base58' },
 *     ],
 *   },
 * };
 * ```
 */
export type KeyringCapabilities = Infer<typeof KeyringCapabilitiesStruct>;
