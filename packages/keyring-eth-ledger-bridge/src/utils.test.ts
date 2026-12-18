import {
  Common,
  Mainnet,
  Hardfork,
  createCustomCommon,
} from '@ethereumjs/common';
import { RLP } from '@ethereumjs/rlp';
import { createTx } from '@ethereumjs/tx';
import { bytesToHex } from '@ethereumjs/util';
import { remove0x } from '@metamask/byte-utils';

import { getTransactionSelector } from './utils.js';

const TRANSFER_SELECTOR = '0xa9059cbb';
const TRANSFER_FROM_SELECTOR = '0x23b872dd';
const APPROVE_SELECTOR = '0x095ea7b3';

describe('getTransactionSelector', () => {
  const commonLegacy = new Common({
    chain: Mainnet,
    hardfork: Hardfork.Berlin,
  });
  const common1559 = new Common({
    chain: Mainnet,
    hardfork: Hardfork.London,
  });

  it('returns the first four bytes of calldata for a legacy serialized tx', () => {
    const tx = createTx(
      {
        nonce: '0x00',
        gasPrice: '0x01',
        gasLimit: '0x5208',
        to: '0x0000000000000000000000000000000000000000',
        value: '0x00',
        data: `${TRANSFER_SELECTOR}00`,
      },
      { common: commonLegacy },
    );
    const serializedHex = bytesToHex(tx.serialize());
    expect(getTransactionSelector(serializedHex)).toBe(TRANSFER_SELECTOR);
  });

  it('returns the selector for an EIP-1559 serialized tx', () => {
    const tx = createTx(
      {
        type: 2,
        nonce: '0x00',
        maxFeePerGas: '0x01',
        maxPriorityFeePerGas: '0x01',
        gasLimit: '0x5208',
        to: '0x0000000000000000000000000000000000000000',
        value: '0x00',
        data: `${TRANSFER_SELECTOR}deadbeef`,
      },
      { common: common1559 },
    );
    const serializedHex = bytesToHex(tx.serialize());
    expect(getTransactionSelector(serializedHex)).toBe(TRANSFER_SELECTOR);
  });

  it('accepts hex without a 0x prefix', () => {
    const tx = createTx(
      {
        nonce: '0x00',
        gasPrice: '0x01',
        gasLimit: '0x5208',
        to: '0x0000000000000000000000000000000000000000',
        value: '0x00',
        data: `${TRANSFER_SELECTOR}00`,
      },
      { common: commonLegacy },
    );
    const serializedHex = remove0x(bytesToHex(tx.serialize()));
    expect(getTransactionSelector(serializedHex)).toBe(TRANSFER_SELECTOR);
  });

  it('returns undefined when calldata is empty', () => {
    const tx = createTx(
      {
        nonce: '0x00',
        gasPrice: '0x01',
        gasLimit: '0x5208',
        to: '0x0000000000000000000000000000000000000000',
        value: '0x00',
        data: '0x',
      },
      { common: commonLegacy },
    );
    expect(getTransactionSelector(bytesToHex(tx.serialize()))).toBeUndefined();
  });

  it('returns undefined for invalid serialized hex', () => {
    expect(getTransactionSelector('0xnothex')).toBeUndefined();
  });

  it('returns transferFrom selector when calldata uses transferFrom', () => {
    const tx = createTx(
      {
        nonce: '0x00',
        gasPrice: '0x01',
        gasLimit: '0x5208',
        to: '0x0000000000000000000000000000000000000000',
        value: '0x00',
        data: `${TRANSFER_FROM_SELECTOR}00`,
      },
      { common: commonLegacy },
    );
    expect(getTransactionSelector(bytesToHex(tx.serialize()))).toBe(
      TRANSFER_FROM_SELECTOR,
    );
  });

  it('returns approve selector when calldata uses approve', () => {
    const tx = createTx(
      {
        nonce: '0x00',
        gasPrice: '0x01',
        gasLimit: '0x5208',
        to: '0x0000000000000000000000000000000000000000',
        value: '0x00',
        data: `${APPROVE_SELECTOR}00`,
      },
      { common: commonLegacy },
    );
    expect(getTransactionSelector(bytesToHex(tx.serialize()))).toBe(
      APPROVE_SELECTOR,
    );
  });

  it('returns undefined when calldata is shorter than four bytes', () => {
    const tx = createTx(
      {
        nonce: '0x00',
        gasPrice: '0x01',
        gasLimit: '0x5208',
        to: '0x0000000000000000000000000000000000000000',
        value: '0x00',
        data: '0xabcd',
      },
      { common: commonLegacy },
    );
    expect(getTransactionSelector(bytesToHex(tx.serialize()))).toBeUndefined();
  });

  it.each([1, 56, 137])(
    'returns the selector for a legacy EIP-155 signing payload on chain %s',
    (chainId) => {
      const common = createCustomCommon({ chainId }, Mainnet);
      const tx = createTx(
        {
          nonce: '0x00',
          gasPrice: '0x01',
          gasLimit: '0x5208',
          to: '0x0000000000000000000000000000000000000000',
          value: '0x00',
          data: `${TRANSFER_SELECTOR}00`,
        },
        { common },
      );
      const payload = bytesToHex(
        RLP.encode(tx.getMessageToSign() as Uint8Array[]),
      );
      expect(getTransactionSelector(payload)).toBe(TRANSFER_SELECTOR);
    },
  );

  it('returns undefined for empty input', () => {
    expect(getTransactionSelector('0x')).toBeUndefined();
  });

  it('returns undefined when the calldata field is missing', () => {
    expect(getTransactionSelector('0xc0')).toBeUndefined();
  });

  it('returns undefined for an unknown transaction type', () => {
    expect(getTransactionSelector('0x7fc0')).toBeUndefined();
  });
});
