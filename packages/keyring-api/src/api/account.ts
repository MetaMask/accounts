import { AccountIdStruct } from '@metamask/keyring-utils';
import type { Infer } from '@metamask/superstruct';
import { nonempty, array, enums, object, string } from '@metamask/superstruct';

import { KeyringAccountOptionsStruct } from './account-options.js';
import { CaipChainIdStruct } from './caip.js';

/**
 * Supported Ethereum account types.
 */
export enum EthAccountType {
  Eoa = 'eip155:eoa',
  Erc4337 = 'eip155:erc4337',
}

/**
 * Supported Bitcoin account types.
 */
export enum BtcAccountType {
  P2pkh = 'bip122:p2pkh',
  P2sh = 'bip122:p2sh',
  P2wpkh = 'bip122:p2wpkh',
  P2tr = 'bip122:p2tr',
}

/**
 * Supported Solana account types.
 */
export enum SolAccountType {
  DataAccount = 'solana:data-account',
}

/**
 * Supported Tron account types.
 */
export enum TrxAccountType {
  Eoa = 'tron:eoa',
}

/**
 * Supported Stellar account types.
 *
 * We currently model only the standard Stellar account (G-address).
 * This excludes advanced formats such as muxed (M...) accounts.
 *
 * See: https://developers.stellar.org/docs/build/guides/transactions/pooled-accounts-muxed-accounts-memos
 */
export enum XlmAccountType {
  Account = 'stellar:account',
}

/**
 * Supported XRPL account types.
 *
 * We currently model only the classic XRPL account (`r…` address).
 * This excludes X-addresses (`X…`); use a classic address plus an optional
 * destination tag instead.
 *
 * @see https://xrpl.org/docs/concepts/accounts/addresses
 */
export enum XrpAccountType {
  Account = 'xrpl:account',
}

/**
 * A generic account type. It can be used to represent any account type that is
 * not covered by the other account types. It only applies to non-EVM chains.
 */
export enum AnyAccountType {
  Account = 'any:account',
}

/**
 * Supported account types.
 */
export type KeyringAccountType =
  | `${EthAccountType.Eoa}`
  | `${EthAccountType.Erc4337}`
  | `${BtcAccountType.P2pkh}`
  | `${BtcAccountType.P2sh}`
  | `${BtcAccountType.P2wpkh}`
  | `${BtcAccountType.P2tr}`
  | `${SolAccountType.DataAccount}`
  | `${TrxAccountType.Eoa}`
  | `${XlmAccountType.Account}`
  | `${XrpAccountType.Account}`
  | `${AnyAccountType.Account}`;

/**
 * Struct for {@link KeyringAccountType}.
 */
export const KeyringAccountTypeStruct = enums([
  `${EthAccountType.Eoa}`,
  `${EthAccountType.Erc4337}`,
  `${BtcAccountType.P2pkh}`,
  `${BtcAccountType.P2sh}`,
  `${BtcAccountType.P2wpkh}`,
  `${BtcAccountType.P2tr}`,
  `${SolAccountType.DataAccount}`,
  `${TrxAccountType.Eoa}`,
  `${XlmAccountType.Account}`,
  `${XrpAccountType.Account}`,
  `${AnyAccountType.Account}`,
]);

/**
 * A struct which represents a Keyring account object. It is abstract enough to
 * be used with any blockchain. Specific blockchain account types should extend
 * this struct.
 *
 * See {@link KeyringAccount}.
 */
export const KeyringAccountStruct = object({
  /**
   * Account ID (UUIDv4).
   */
  id: AccountIdStruct,

  /**
   * Account type.
   */
  type: enums([
    `${EthAccountType.Eoa}`,
    `${EthAccountType.Erc4337}`,
    `${BtcAccountType.P2pkh}`,
    `${BtcAccountType.P2sh}`,
    `${BtcAccountType.P2wpkh}`,
    `${BtcAccountType.P2tr}`,
    `${SolAccountType.DataAccount}`,
    `${TrxAccountType.Eoa}`,
    `${XlmAccountType.Account}`,
    `${XrpAccountType.Account}`,
    `${AnyAccountType.Account}`,
  ]),

  /**
   * Account main address.
   */
  address: string(),

  /**
   * Account supported scopes (CAIP-2 chain IDs).
   */
  scopes: nonempty(array(CaipChainIdStruct)),

  /**
   * Account options.
   */
  options: KeyringAccountOptionsStruct,

  /**
   * Account supported methods.
   */
  methods: array(string()),
});

/**
 * Keyring Account type represents an account and its properties from the
 * point of view of the keyring.
 */
export type KeyringAccount = Infer<typeof KeyringAccountStruct>;
