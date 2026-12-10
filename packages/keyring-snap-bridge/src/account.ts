import type { KeyringAccount, KeyringAccountType } from '@metamask/keyring-api';
import {
  BtcAccountType,
  BtcP2pkhAccountStruct,
  BtcP2shAccountStruct,
  BtcP2wpkhAccountStruct,
  BtcP2trAccountStruct,
  EthAccountType,
  EthEoaAccountStruct,
  EthErc4337AccountStruct,
  AnyAccountType,
  KeyringAccountStruct,
  SolAccountType,
  SolDataAccountStruct,
  TrxAccountType,
  TrxEoaAccountStruct,
  XlmAccountType,
  XlmAccountStruct,
  XrpAccountType,
  XrpAccountStruct,
  isEvmAccountType,
} from '@metamask/keyring-api';
import { assert, omit } from '@metamask/superstruct';
import type { Infer } from '@metamask/superstruct';

import { isAccountV1, transformAccountV1 } from './migrations/index.js';
/**
 * A `KeyringAccount` with some optional fields which can be used to keep
 * the retro-compatility with older version of keyring accounts/events.
 */
export const KeyringAccountV1Struct = omit(KeyringAccountStruct, ['scopes']);

export type KeyringAccountV1 = Infer<typeof KeyringAccountV1Struct>;

/**
 * Assert that an account-like object matches its actual account type.
 *
 * @param account - The account-like object.
 * @returns The account as normal `KeyringAccount`.
 */
export function assertKeyringAccount<
  Account extends { type: KeyringAccountType },
>(account: Account): KeyringAccount {
  // TODO: We should use a `selectiveUnion` for this and probably use it to define
  // the `KeyringAccount`. This would also required to have a "generic `KeyringAccount`"
  // definition.
  switch (account.type) {
    case BtcAccountType.P2pkh: {
      assert(account, BtcP2pkhAccountStruct);
      return account;
    }
    case BtcAccountType.P2sh: {
      assert(account, BtcP2shAccountStruct);
      return account;
    }
    case BtcAccountType.P2wpkh: {
      assert(account, BtcP2wpkhAccountStruct);
      return account;
    }
    case BtcAccountType.P2tr: {
      assert(account, BtcP2trAccountStruct);
      return account;
    }
    case SolAccountType.DataAccount: {
      assert(account, SolDataAccountStruct);
      return account;
    }
    case EthAccountType.Erc4337: {
      assert(account, EthErc4337AccountStruct);
      return account;
    }
    case EthAccountType.Eoa: {
      assert(account, EthEoaAccountStruct);
      return account;
    }
    case TrxAccountType.Eoa: {
      assert(account, TrxEoaAccountStruct);
      return account;
    }
    case XlmAccountType.Account: {
      assert(account, XlmAccountStruct);
      return account;
    }
    case XrpAccountType.Account: {
      assert(account, XrpAccountStruct);
      return account;
    }
    case AnyAccountType.Account: {
      assert(account, KeyringAccountStruct);
      return account;
    }
    default: {
      // For now, we cannot much more than this (this should also, never happen)!
      // NOTE: We could use a  "generic `KeyringAccount` type" here though.
      // `account.type` is inferred as `never` in this branch (the switch is
      // exhaustive), so construct the string explicitly to satisfy
      // `restrict-template-expressions`.
      throw new Error(`Unknown account type: '${String(account.type)}'`);
    }
  }
}

/**
 * Transform any versionned account to a `KeyringAccount`.
 *
 * @param accountToTransform - The account to transform.
 * @returns A valid transformed `KeyringAccount`.
 */
export function transformAccount(
  accountToTransform: KeyringAccountV1 | KeyringAccount,
): KeyringAccount {
  // To keep the retro-compatibility with older keyring-api versions, we identify the account's
  // version and transform it to the latest `KeyringAccount` representation.
  const account = isAccountV1(accountToTransform)
    ? transformAccountV1(accountToTransform)
    : accountToTransform;

  // We still assert that the converted account is valid according to their account's type.
  return assertKeyringAccount(account);
}

/**
 * Normalize account's address.
 *
 * EVM addresses are lowercased; non-EVM addresses (e.g. Solana) are
 * left as-is because they are case-sensitive.
 *
 * @param account - The account.
 * @returns The normalized account address.
 */
export function normalizeAccountAddress(account: KeyringAccount): string {
  return isEvmAccountType(account.type)
    ? account.address.toLowerCase()
    : account.address;
}

/**
 * Normalize a `KeyringAccount` (e.g., its address).
 *
 * @param account - The account to normalize.
 * @returns The normalized `KeyringAccount`.
 */
export function normalizeAccount(account: KeyringAccount): KeyringAccount {
  return {
    ...account,
    // Normalization is only meaningful for EVM addresses. Since Snaps might be using checksum addresses, we should normalize
    // them in the "MetaMask world" to keep compatibility with the rest of the codebase (e.g. when comparing addresses, etc.).
    address: normalizeAccountAddress(account),
  };
}
