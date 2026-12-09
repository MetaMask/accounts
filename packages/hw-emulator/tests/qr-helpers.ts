import { DataType, EthSignRequest } from '@keystonehq/bc-ur-registry-eth';
import { randomUUID } from 'node:crypto';

import {
  QR_EMULATOR_ACCOUNT_DERIVATION_PATH,
  QR_EMULATOR_CHILDREN_PATH,
  QR_EMULATOR_DEFAULT_XFP,
  QR_EMULATOR_FIRST_ADDRESS_PATH,
  QR_EMULATOR_SEED,
} from '../src/qr/constants';
import type { SerializedUR, SynthesizeOptions } from '../src/qr/core/ur-synth';

/** Canonical synthesize options shared by the QR test suites. */
export const BASE_SYNTHESIZE_OPTIONS: SynthesizeOptions = {
  seed: QR_EMULATOR_SEED,
  accountPath: QR_EMULATOR_ACCOUNT_DERIVATION_PATH,
  childrenPath: QR_EMULATOR_CHILDREN_PATH,
  xfp: QR_EMULATOR_DEFAULT_XFP,
  deviceName: 'Keystone Test',
  pairMode: 'crypto-account',
  descriptorCount: 5,
};

// Build a minimal valid `eth-sign-request` SerializedUR the way the keyring does.
export function buildSignRequestUr({
  signData = Buffer.from('deadbeef', 'hex'),
  dataType = DataType.personalMessage,
  hdPath = QR_EMULATOR_FIRST_ADDRESS_PATH,
  requestId = randomUUID(),
  chainId,
  address,
}: {
  signData?: Buffer;
  dataType?: DataType;
  hdPath?: string;
  requestId?: string;
  chainId?: number;
  address?: string;
} = {}): SerializedUR {
  const request = EthSignRequest.constructETHRequest(
    signData,
    dataType,
    hdPath,
    QR_EMULATOR_DEFAULT_XFP.replace('0x', ''),
    requestId,
    chainId,
    address,
  );
  const ur = request.toUR();
  return { type: ur.type, cbor: ur.cbor.toString('hex') };
}
