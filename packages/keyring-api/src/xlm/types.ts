import type { Infer, Struct } from '@metamask/superstruct';
import { array, enums, literal, nonempty, object } from '@metamask/superstruct';
import { definePattern } from '@metamask/utils';

import {
  CaipChainIdStruct,
  KeyringAccountStruct,
  XlmAccountType,
} from '../api/index.js';

/**
 * Stellar account addresses use strkey encoding: non-muxed accounts start with `G`
 * and are 56 characters long.
 *
 * TODO: Add checksum validation.
 */
export const XlmAddressStruct: Struct<string, null> = definePattern(
  'XlmAddress',
  /^G[A-Z2-7]{55}$/u,
);

/**
 * Supported Stellar methods.
 */
export enum XlmMethod {
  SignMessage = 'signMessage',
  SignTransaction = 'signTransaction',
  SignAuthEntry = 'signAuthEntry',
}

export const XlmAccountStruct = object({
  ...KeyringAccountStruct.schema,
  /**
   * Account address.
   */
  address: XlmAddressStruct,
  /**
   * Account type.
   */
  type: literal(`${XlmAccountType.Account}`),
  /**
   * Account supported scopes (CAIP-2 chain IDs).
   */
  scopes: nonempty(array(CaipChainIdStruct)),
  /**
   * Account supported methods.
   */
  methods: array(enums(Object.values(XlmMethod))),
});

export type XlmAccount = Infer<typeof XlmAccountStruct>;
