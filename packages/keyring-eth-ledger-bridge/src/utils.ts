import { RLP } from '@ethereumjs/rlp';
import { bytesToHex, hexToBytes } from '@ethereumjs/util';
import { add0x } from '@metamask/byte-utils';

// Legacy transactions are a bare RLP list, so their first byte is >= 0xc0.
// Typed transactions start with a one byte type below 0x7f.
const LEGACY_TX_MIN_FIRST_BYTE = 0xc0;

/**
 * Returns the position of the calldata field in the RLP list of a transaction.
 *
 * The selector is read from the RLP directly instead of building a
 * transaction, because the payload sent to the Ledger for legacy transactions
 * is the EIP-155 signing payload (`v` is the chain ID, `r` and `s` are 0), which
 * `@ethereumjs/tx` rejects when parsed without a matching `common`.
 *
 * @param firstByte - First byte of the serialized transaction.
 * @returns The index of the calldata field, or undefined for unknown types.
 */
function getCalldataIndex(firstByte: number): number | undefined {
  if (firstByte >= LEGACY_TX_MIN_FIRST_BYTE) {
    return 5; // [nonce, gasPrice, gasLimit, to, value, data, ...]
  }
  switch (firstByte) {
    case 1:
      return 6; // [chainId, nonce, gasPrice, gasLimit, to, value, data, ...]
    case 2:
    case 3:
    case 4:
      return 7; // [chainId, nonce, maxPriorityFee, maxFee, gasLimit, to, value, data, ...]
    default:
      return undefined;
  }
}

/**
 * Returns the 4-byte selector from raw serialized transaction hex or undefined if not present.
 * Supports legacy RLP and EIP-2718 typed transactions (via `@ethereumjs/tx`).
 *
 * @param rawTxHex - Raw serialized transaction hex (with or without `0x` prefix).
 * @returns The selector (`0x` + 8 hex digits, lowercased) or undefined if parsing fails or no calldata.
 */
export function getTransactionSelector(rawTxHex: string): string | undefined {
  try {
    const bytes = hexToBytes(add0x(rawTxHex));
    const [firstByte] = bytes;
    const dataIndex =
      firstByte === undefined ? undefined : getCalldataIndex(firstByte);
    if (firstByte === undefined || dataIndex === undefined) {
      return undefined;
    }
    const fields = RLP.decode(
      firstByte >= LEGACY_TX_MIN_FIRST_BYTE ? bytes : bytes.slice(1),
    );
    const data = Array.isArray(fields) ? fields[dataIndex] : undefined;
    if (!(data instanceof Uint8Array)) {
      return undefined;
    }
    const dataHex = bytesToHex(data);
    const selectorSize = 2 /* 0x */ + 4 * 2; /* 4 bytes (hex) */
    if (dataHex.length >= selectorSize) {
      return dataHex.slice(0, selectorSize).toLowerCase();
    }
  } catch {
    // ignore parse errors
  }
  return undefined;
}
