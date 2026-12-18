import type { Hex } from '@metamask/byte-utils';
import type { Infer, Struct } from '@metamask/superstruct';
import { nonempty, array, enums, literal, object } from '@metamask/superstruct';
import { definePattern } from '@metamask/utils';

import {
  CaipChainIdStruct,
  EthAccountType,
  KeyringAccountStruct,
} from '../api/index.js';
import { EthScope } from './constants.js';

const ETH_BYTES_REGEX = /^0x[0-9a-f]*$/iu;
export const EthBytesStruct: Struct<string, null> = definePattern(
  'EthBytes',
  ETH_BYTES_REGEX,
);
// Stricter struct that uses `Hex` as final type.
export const EthBytesStrictStruct: Struct<Hex, null> = definePattern<Hex>(
  'EthBytesStrict',
  ETH_BYTES_REGEX,
);

const ETH_ADDRESS_REGEX = /^0x[0-9a-f]{40}$/iu;
export const EthAddressStruct: Struct<string, null> = definePattern(
  'EthAddress',
  ETH_ADDRESS_REGEX,
);
// Stricter struct that uses `Hex` as final type.
export const EthAddressStrictStruct: Struct<Hex, null> = definePattern<Hex>(
  'EthAddressStrict',
  ETH_ADDRESS_REGEX,
);

export const EthUint256Struct: Struct<string, null> = definePattern(
  'EthUint256',
  /^0x([1-9a-f][0-9a-f]*|0)$/iu,
);

/**
 * Supported Ethereum methods.
 */
export enum EthMethod {
  // General signing methods
  PersonalSign = 'personal_sign',
  Sign = 'eth_sign',
  SignTransaction = 'eth_signTransaction',
  SignTypedDataV1 = 'eth_signTypedData_v1',
  SignTypedDataV3 = 'eth_signTypedData_v3',
  SignTypedDataV4 = 'eth_signTypedData_v4',
  // ERC-4337 methods
  PrepareUserOperation = 'eth_prepareUserOperation',
  PatchUserOperation = 'eth_patchUserOperation',
  SignUserOperation = 'eth_signUserOperation',
}

export const EthEoaAccountStruct = object({
  ...KeyringAccountStruct.schema,

  /**
   * Account address.
   */
  address: EthAddressStruct,

  /**
   * Account type.
   */
  type: literal(`${EthAccountType.Eoa}`),

  /**
   * Account scopes (must be ['eip155:0']).
   */
  scopes: nonempty(array(literal(EthScope.Eoa))),

  /**
   * Account supported methods.
   */
  methods: array(
    enums([
      `${EthMethod.PersonalSign}`,
      `${EthMethod.Sign}`,
      `${EthMethod.SignTransaction}`,
      `${EthMethod.SignTypedDataV1}`,
      `${EthMethod.SignTypedDataV3}`,
      `${EthMethod.SignTypedDataV4}`,
    ]),
  ),
});

export type EthEoaAccount = Infer<typeof EthEoaAccountStruct>;

export const EthErc4337AccountStruct = object({
  ...KeyringAccountStruct.schema,

  /**
   * Account address.
   */
  address: EthAddressStruct,

  /**
   * Account type.
   */
  type: literal(`${EthAccountType.Erc4337}`),

  /**
   * Account supported scopes (CAIP-2 chain IDs).
   */
  scopes: nonempty(array(CaipChainIdStruct)),

  /**
   * Account supported methods.
   */
  methods: array(
    enums([
      `${EthMethod.PersonalSign}`,
      `${EthMethod.Sign}`,
      `${EthMethod.SignTypedDataV1}`,
      `${EthMethod.SignTypedDataV3}`,
      `${EthMethod.SignTypedDataV4}`,
      `${EthMethod.PrepareUserOperation}`,
      `${EthMethod.PatchUserOperation}`,
      `${EthMethod.SignUserOperation}`,
    ]),
  ),
});

export type EthErc4337Account = Infer<typeof EthErc4337AccountStruct>;
