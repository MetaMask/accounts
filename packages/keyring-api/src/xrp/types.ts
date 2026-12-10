import type { Infer } from '@metamask/superstruct';
import { array, enums, literal, nonempty, object } from '@metamask/superstruct';
import { definePattern } from '@metamask/utils';

import {
  CaipChainIdStruct,
  KeyringAccountStruct,
  XrpAccountType,
} from '../api/index.js';

/**
 * XRPL classic account addresses are Base58Check-encoded strings that start
 * with `r` and are typically 25–35 characters. X-addresses (`X…`) are not
 * supported; callers should use a classic address plus optional destination
 * tag.
 *
 * TODO: Add checksum validation.
 *
 * @see https://xrpl.org/docs/concepts/accounts/addresses
 */
export const XrpAddressStruct = definePattern(
  'XrpAddress',
  /^r[1-9A-HJ-NP-Za-km-z]{24,34}$/u,
);

/**
 * Supported XRPL methods.
 */
export enum XrpMethod {
  SignMessage = 'signMessage',
  SignTransaction = 'signTransaction',
}

export const XrpAccountStruct = object({
  ...KeyringAccountStruct.schema,
  /**
   * Account address.
   */
  address: XrpAddressStruct,
  /**
   * Account type.
   */
  type: literal(`${XrpAccountType.Account}`),
  /**
   * Account supported scopes (CAIP-2 chain IDs).
   */
  scopes: nonempty(array(CaipChainIdStruct)),
  /**
   * Account supported methods.
   */
  methods: array(enums(Object.values(XrpMethod))),
});

export type XrpAccount = Infer<typeof XrpAccountStruct>;
