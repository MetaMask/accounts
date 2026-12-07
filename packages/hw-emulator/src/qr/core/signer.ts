/* eslint-disable no-restricted-globals -- Buffer is required for ECDSA signing. */

/* eslint-disable id-length -- v is the canonical ECDSA recovery component name. */

import { RLP } from '@ethereumjs/rlp';
import { bigIntToUnpaddedBytes } from '@ethereumjs/util';
import {
  ETHSignature,
  EthSignRequest,
  DataType,
} from '@keystonehq/bc-ur-registry-eth';
import {
  personalSign,
  signTypedData,
  SignTypedDataVersion,
} from '@metamask/eth-sig-util';
import { add0x } from '@metamask/utils';
import { keccak256 } from 'ethereum-cryptography/keccak';
import { ecdsaSign } from 'secp256k1';

import { QR_EMULATOR_SEED, deriveKey } from '../constants';
import type { SerializedUR } from './ur-synth';

/** Options for the signer. */
export type SignerOptions = {
  /** BIP-39 mnemonic seed used to derive signing keys. */
  seed: string;
};

/**
 * Derive the 32-byte private key at a full derivation path from a seed.
 *
 * @param seed - The BIP-39 mnemonic.
 * @param path - The full derivation path, with or without a leading `m/`.
 * @returns The 32-byte private key.
 */
export function derivePrivateKey(seed: string, path: string): Buffer {
  const normalized = path.startsWith('m') ? path : `m/${path}`;
  return Buffer.from(deriveKey(seed, normalized).privateKey);
}

/**
 * Sign an RLP-encoded transaction signing payload. Legacy transactions honour
 * EIP-155 (9 RLP items) with `v = chainId * 2 + 35 + recid`, else use pre-
 * EIP-155 `v` (27/28); typed transactions use parity `v` (0/1).
 *
 * @param signData - The RLP-encoded signing payload.
 * @param dataType - The BC-UR registry data type.
 * @param privateKey - The 32-byte private key.
 * @returns The 64-byte `r || s` signature followed by `v`.
 */
function signTransactionPayload(
  signData: Buffer,
  dataType: DataType,
  privateKey: Buffer,
): Buffer {
  const { signature, recid } = ecdsaSign(
    Uint8Array.from(keccak256(signData)),
    Uint8Array.from(privateKey),
  );

  let v: Buffer;
  if (dataType === DataType.transaction) {
    const decoded = RLP.decode(signData);
    if (Array.isArray(decoded) && decoded.length === 9) {
      const chainId = BigInt(
        `0x${Buffer.from(decoded[6] as Uint8Array).toString('hex') || '0'}`,
      );
      v = Buffer.from(
        bigIntToUnpaddedBytes(chainId * 2n + 35n + BigInt(recid)),
      );
    } else {
      v = Buffer.from([27 + recid]);
    }
  } else {
    v = Buffer.from([recid]);
  }

  return Buffer.concat([signature, v]);
}

/**
 * Sign an EIP-191 personal message payload; `v` is 27/28.
 *
 * @param signData - The raw message bytes.
 * @param privateKey - The 32-byte private key.
 * @returns The 65-byte `r || s || v` signature.
 */
function signPersonalMessagePayload(
  signData: Buffer,
  privateKey: Buffer,
): Buffer {
  return Buffer.from(
    personalSign({ privateKey, data: add0x(signData.toString('hex')) }).slice(
      2,
    ),
    'hex',
  );
}

/**
 * Sign EIP-712 typed data (v4); `v` is 27/28.
 *
 * @param signData - The UTF-8 JSON-encoded typed data.
 * @param privateKey - The 32-byte private key.
 * @returns The 65-byte `r || s || v` signature.
 */
function signTypedDataPayload(signData: Buffer, privateKey: Buffer): Buffer {
  return Buffer.from(
    signTypedData({
      privateKey,
      data: JSON.parse(signData.toString('utf8')),
      version: SignTypedDataVersion.V4,
    }).slice(2),
    'hex',
  );
}

/**
 * Decode an `EthSignRequest` SerializedUR into the registry object.
 *
 * @param ur - The SerializedUR (type `eth-sign-request`).
 * @returns The decoded EthSignRequest.
 */
export function decodeSignRequest(ur: SerializedUR): EthSignRequest {
  return EthSignRequest.fromCBOR(Buffer.from(ur.cbor, 'hex'));
}

/**
 * Sign an `EthSignRequest` SerializedUR into an `eth-signature` SerializedUR,
 * echoing the incoming request id so the QR keyring's validation passes.
 *
 * @param ur - The SerializedUR of the sign request.
 * @param options - Signer options.
 * @returns A SerializedUR (type `eth-signature`).
 */
export function signRequest(
  ur: SerializedUR,
  options: SignerOptions = { seed: QR_EMULATOR_SEED },
): SerializedUR {
  const request = decodeSignRequest(ur);
  const dataType = request.getDataType();
  const signData = Buffer.from(request.getSignData());
  const path = request.getDerivationPath();
  if (!path) {
    throw new Error('EthSignRequest missing derivation path');
  }
  const privateKey = derivePrivateKey(options.seed, path);

  let signature: Buffer;
  switch (dataType) {
    case DataType.transaction:
    case DataType.typedTransaction:
      signature = signTransactionPayload(signData, dataType, privateKey);
      break;
    case DataType.personalMessage:
      signature = signPersonalMessagePayload(signData, privateKey);
      break;
    case DataType.typedData:
      signature = signTypedDataPayload(signData, privateKey);
      break;
    default:
      throw new Error(
        `Unsupported sign request data type: ${String(dataType)}`,
      );
  }

  const result = new ETHSignature(signature, request.getRequestId()).toUR();
  return { type: result.type, cbor: result.cbor.toString('hex') };
}
