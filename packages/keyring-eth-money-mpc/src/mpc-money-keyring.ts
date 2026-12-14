import { hashPersonalMessage, isHexString } from '@ethereumjs/util';
import { sha256 } from '@metamask/cryptography/sha';
import type {
  TypedDataV1,
  TypedMessage,
  SignTypedDataVersion,
  MessageTypes,
  EIP7702Authorization,
} from '@metamask/eth-sig-util';
import { hashEIP7702Authorization } from '@metamask/eth-sig-util';
import { Purpose } from '@metamask/key-derivation-purposes';
import { KeyRoot } from '@metamask/keyring-sdk';
import { CL24DKM, CL24ThresholdKeySerializer } from '@metamask/mfa-wallet-cl24';
import type { CL24ThresholdKey } from '@metamask/mfa-wallet-cl24';
import { Dkls23TssLib } from '@metamask/mfa-wallet-dkls23';
import type {
  PartyId,
  RootNetworkSession,
  ShareBinding,
} from '@metamask/mfa-wallet-interface';
import type { CentrifugeIdentity } from '@metamask/mfa-wallet-network';
import {
  CentrifugeIdentitySerializer,
  CentrifugeNetworkManager,
  createScopedSessionId,
} from '@metamask/mfa-wallet-network';
import {
  integer,
  is,
  min,
  nonempty,
  nullable,
  string,
  type,
} from '@metamask/superstruct';
import {
  bytesToBase64,
  bytesToHex,
  HexAddressStruct,
  hexToBytes,
  JsonStruct,
  stringToBytes,
} from '@metamask/utils';
import type { Hex, Json } from '@metamask/utils';

import type { CheckKeyShareResult } from './cloud.js';
import {
  checkKeyShare as checkKeyShareRemote,
  createKey as startCreateKey,
  getNetId,
  loadKeyShareBackup,
  registerClient,
  rotateKeyShares as startRotateKeyShares,
  setActiveEpoch,
  sign as startSign,
  storeKeyShareBackup,
} from './cloud.js';
import { MFA_REQUIRED_CODE } from './types.js';
import type {
  MoneyAccountSignatureRequest,
  MpcMoneyKeyring as MpcMoneyKeyringContract,
  MpcMoneyKeyringAccountState,
  MpcMoneyKeyringOpts,
  MpcMoneyKeyringSerializer,
  MpcMoneyKeyringState,
  ProfileTokenOpts,
} from './types.js';
import {
  AES_GCM_IV_LENGTH,
  decryptBytes,
  encryptBytes,
  equalAddresses,
  generateSessionNonce,
  getSignedTypedDataHash,
  parseSignedTypedDataVersion,
  publicKeyToAddressHex,
  toEthSig,
} from './util.js';

const mpcMoneyKeyringType = 'MPC Money Keyring';
const TSS_HAVE_SETUP_MESSAGE_TYPE = 'tss-have-setup';
const STATUS_MESSAGE_TYPE = 'status';
const STATUS_DATA_PERSISTED_PAYLOAD = 'data persisted';
const STATUS_SIGNING_COMPLETED_PAYLOAD = 'signing completed';
const CLIENT_SHARE_INDEX = 0;
const SERVER_SHARE_INDEX = 1;
const SIGNING_THRESHOLD = 2;
const INITIAL_SHARE_EPOCH = 1;
const MPC_APPROVAL_HASH_DOMAIN = 'mpc/v1';

const InitializedStorageStruct = type({
  netCreds: JsonStruct,
  keyShare: JsonStruct,
  serverNetId: nonempty(string()),
  shareEpoch: min(integer(), 1),
  tssSetup: nullable(string()),
});

const AddressOnlyStorageStruct = type({
  address: HexAddressStruct,
});

/**
 * Hash the approval fields in MPC wire order.
 *
 * @param operation - The operation being approved.
 * @param fields - Request fields to bind.
 * @returns The 32-byte approval hash.
 */
async function hashApprovalRequest(
  operation: NonNullable<ProfileTokenOpts['operation']>,
  ...fields: (string | number)[]
): Promise<Uint8Array> {
  const input = [MPC_APPROVAL_HASH_DOMAIN, operation, ...fields];
  const bytes = stringToBytes(JSON.stringify(input));
  return await sha256(bytes);
}

/**
 * Whether `state` carries the initialized-keyring fields.
 *
 * A payload with these fields that fails {@link InitializedStorageStruct}
 * is rejected, instead of being treated as missing state.
 *
 * @param state - Candidate persisted state.
 * @returns True when every initialized field is present.
 */
function hasInitializedFields(state: object): boolean {
  return (
    'netCreds' in state &&
    'keyShare' in state &&
    'serverNetId' in state &&
    'shareEpoch' in state &&
    'tssSetup' in state
  );
}

/**
 * Wait for a backend `status` message and assert it matches `expectedStatus`.
 *
 * @param networkSession - Root network session shared with the backend.
 * @param peerNetId - Server network id.
 * @param expectedStatus - Payload the backend must send for this operation.
 */
async function waitForDoneStatus(
  networkSession: RootNetworkSession,
  peerNetId: PartyId,
  expectedStatus: string,
): Promise<void> {
  const status = new TextDecoder().decode(
    await networkSession.receiveMessage(peerNetId, STATUS_MESSAGE_TYPE),
  );
  if (status !== expectedStatus) {
    throw new Error(`Expected status ${expectedStatus}, received ${status}`);
  }
}

/**
 * Assert that the latest share and backup epochs both equal `expectedEpoch`.
 *
 * @param check - Backend epoch metadata.
 * @param expectedEpoch - Epoch that must be ready for activation.
 */
function assertEpochReady(
  check: CheckKeyShareResult,
  expectedEpoch: number,
): void {
  if (
    check.latestShareEpoch !== expectedEpoch ||
    check.latestBackupEpoch !== expectedEpoch
  ) {
    throw new Error(
      `Share epoch ${expectedEpoch} is not ready (latestShareEpoch=${String(
        check.latestShareEpoch,
      )}, latestBackupEpoch=${String(check.latestBackupEpoch)})`,
    );
  }
}

/**
 * Share bindings for the client/server pair.
 *
 * @param clientNetId - Client (share 0) network id.
 * @param serverNetId - Server (share 1) network id.
 * @returns Bindings with fixed share indexes.
 */
function shareBindings(
  clientNetId: PartyId,
  serverNetId: PartyId,
): ShareBinding[] {
  return [
    { netId: clientNetId, shareIndex: CLIENT_SHARE_INDEX },
    { netId: serverNetId, shareIndex: SERVER_SHARE_INDEX },
  ];
}

/**
 * 2-of-2 Ethereum money keyring. The client holds one DKLS23 share and signs
 * with a cloud peer. Shares are stored as encrypted epochs on the backend.
 *
 * The controller keyring type is `'MPC Money Keyring'`.
 */
export class MpcMoneyKeyring implements MpcMoneyKeyringContract {
  /**
   * Keyring type registered with the controller.
   */
  static type: string = mpcMoneyKeyringType;

  readonly type: string = mpcMoneyKeyringType;

  readonly isReadOnly: boolean;

  readonly #networkManager: CentrifugeNetworkManager;

  readonly #tss: Dkls23TssLib;

  readonly #dkm: CL24DKM;

  #state?: MpcMoneyKeyringAccountState;

  readonly #cloudURL: string;

  readonly #serializer: MpcMoneyKeyringSerializer;

  readonly #getProfileToken: (opts?: ProfileTokenOpts) => Promise<string>;

  readonly #getPrimaryMnemonic: MpcMoneyKeyringOpts['getPrimaryMnemonic'];

  #opQueue: Promise<void> = Promise.resolve();

  /**
   * Create a keyring bound to the given cloud and relayer endpoints.
   *
   * The keyring stays uninitialized until {@link MpcMoneyKeyring.setup} or
   * {@link MpcMoneyKeyring.deserialize}.
   *
   * @param opts - TSS libraries, backend URLs, and token callbacks.
   */
  constructor(opts: MpcMoneyKeyringOpts) {
    this.isReadOnly = !opts.isMfaAvailable;
    this.#dkm = new CL24DKM(opts.cl24Lib);
    this.#tss = new Dkls23TssLib(opts.dkls23Lib);
    this.#cloudURL = opts.cloudURL;
    this.#serializer = {
      thresholdKey: new CL24ThresholdKeySerializer(),
      networkIdentity: new CentrifugeIdentitySerializer(),
    };
    this.#networkManager = new CentrifugeNetworkManager({
      url: opts.relayerURL,
      ...(opts.getTransportToken && {
        getToken: opts.getTransportToken,
      }),
      ...(opts.webSocket === undefined ? {} : { websocket: opts.webSocket }),
    });
    this.#getProfileToken = opts.getProfileToken;
    this.#getPrimaryMnemonic = opts.getPrimaryMnemonic;
  }

  /**
   * Return the serialized state of the keyring.
   *
   * @returns The serialized state of the keyring.
   */
  async serialize(): Promise<Json> {
    if (!this.#state) {
      return {};
    }

    if (this.#state.status === 'address-only') {
      return { address: this.#state.address };
    }

    const { netCreds, keyShare, serverNetId, shareEpoch, tssSetup } =
      this.#state;
    return {
      netCreds: this.#serializer.networkIdentity.toJson(netCreds),
      keyShare: this.#serializer.thresholdKey.toJson(keyShare),
      serverNetId,
      shareEpoch,
      tssSetup: tssSetup === null ? null : bytesToHex(tssSetup),
    };
  }

  /**
   * Initialize the keyring with the given serialized state.
   *
   * @param state - The serialized state of the keyring.
   */
  async deserialize(state: Json): Promise<void> {
    if (!state || typeof state !== 'object') {
      throw new Error('Invalid state');
    }

    if (is(state, InitializedStorageStruct)) {
      this.#state = {
        status: 'initialized',
        netCreds: this.#serializer.networkIdentity.fromJson(state.netCreds),
        keyShare: this.#serializer.thresholdKey.fromJson(state.keyShare),
        serverNetId: state.serverNetId,
        shareEpoch: state.shareEpoch,
        tssSetup: state.tssSetup === null ? null : hexToBytes(state.tssSetup),
      };
      return;
    }

    // `type()` ignores unknown keys, so a payload can carry initialized fields
    // and still not match. Reject that instead of treating it as fresh state.
    if (hasInitializedFields(state)) {
      throw new Error('Invalid state');
    }

    if (is(state, AddressOnlyStorageStruct)) {
      this.#state = { status: 'address-only', address: state.address };
      return;
    }

    // Reject malformed address-only state instead of treating it as fresh state.
    if ('address' in state) {
      throw new Error('Invalid state');
    }
  }

  /**
   * Run key generation or import, inferring the mode from the backend:
   * import when an active epoch exists for the profile, create otherwise.
   * A pending share or backup is replaced by create.
   *
   * A read-only keyring only fetches the account address. A read/write keyring
   * that holds only an address imports the share for that address.
   *
   * Serialized with sign, rotate and sync so overlapping `setup` calls run
   * setup once: the second call waits, sees the initialized state and returns.
   *
   * NOTE: This is deliberately not named `init`: the keyring controller
   * invokes `init` automatically at keyring construction, which would run
   * this network setup under the controller lock. Setup must be run
   * explicitly by the consumer.
   *
   * @returns Resolves when the keyring is initialized.
   */
  async setup(): Promise<void> {
    return this.#serializeOp(async () => {
      if (this.isReadOnly) {
        if (!this.#state) {
          await this.#setupAddressOnly();
        }
        return;
      }

      if (this.#state?.status === 'initialized') {
        return;
      }

      if (this.#state?.status === 'address-only') {
        await this.#setupImport(this.#state.address);
      } else if (await this.#hasBackendKeyState()) {
        await this.#setupImport();
      } else {
        await this.#setupCreate();
      }
    });
  }

  /**
   * Fetch the address of the active key without loading a key share.
   *
   * The backend reports the public key of the latest share, which may be
   * pending. A pending share without an active epoch comes from an unfinished
   * create that a later create replaces, so the address is only trusted when
   * an active epoch exists. A pending rotation keeps the public key.
   */
  async #setupAddressOnly(): Promise<void> {
    const token = await this.#getProfileToken();
    const { activeEpoch, publicKey } = await checkKeyShareRemote({
      baseURL: this.#cloudURL,
      token,
    });
    if (activeEpoch === undefined || publicKey === undefined) {
      throw new Error('MpcMoneyKeyring: no MPC key for this profile');
    }

    this.#state = {
      status: 'address-only',
      address: publicKeyToAddressHex(hexToBytes(publicKey)),
    };
  }

  /**
   * Check whether the backend has an activated key for the profile.
   *
   * A single `check-key-share` query (1FA) is enough. Only `activeEpoch`
   * selects import, because that is the backup `load-key-share-backup` can
   * read. A pending share or backup has no active epoch. Create replaces it,
   * which recovers a setup that crashed before activation.
   *
   * @returns Whether the backend has an activated key for the profile.
   */
  async #hasBackendKeyState(): Promise<boolean> {
    const token = await this.#getProfileToken();
    const { activeEpoch } = await checkKeyShareRemote({
      baseURL: this.#cloudURL,
      token,
    });

    return activeEpoch !== undefined;
  }

  /**
   * Rotate client and server shares to the next epoch, then activate it.
   * Clears local TSS setup so it is rebuilt against the new shares.
   * Serialized with sign and sync so mid-flight state writes cannot race.
   *
   * @returns Resolves when rotation and activation complete.
   */
  async rotateKeyShares(): Promise<void> {
    return this.#serializeOp(async () => {
      const state = this.#assertState();
      const { netCreds, serverNetId, shareEpoch } = state;
      let { keyShare } = state;
      const nextEpoch = shareEpoch + 1;

      const nonce = generateSessionNonce();
      const operation = 'rotate-key-shares';
      const fields = [netCreds.partyId, shareEpoch, nonce];
      const challenge = await hashApprovalRequest(operation, ...fields);
      const token = await this.#getProfileTokenForOperation(
        operation,
        challenge,
      );
      await startRotateKeyShares({
        baseURL: this.#cloudURL,
        token,
        clientNetId: netCreds.partyId,
        nonce,
        expectedActiveEpoch: shareEpoch,
      });

      const netSession = await this.#createNetworkSession(
        netCreds,
        serverNetId,
        nonce,
      );
      try {
        const bindings = shareBindings(netCreds.partyId, serverNetId);
        keyShare = await this.#dkm.rotateKeyShares({
          key: keyShare,
          custodians: bindings,
          networkSession: netSession.createSubsession('dkg-rotate'),
        });
        await waitForDoneStatus(
          netSession,
          serverNetId,
          STATUS_DATA_PERSISTED_PAYLOAD,
        );
      } finally {
        await netSession.disconnect();
      }

      await storeKeyShareBackup({
        baseURL: this.#cloudURL,
        token,
        epoch: nextEpoch,
        attemptNonce: nonce,
        encryptedKeyShare: await this.#encryptKeyShare(keyShare),
      });

      await setActiveEpoch({
        baseURL: this.#cloudURL,
        token,
        epoch: nextEpoch,
      });

      this.#applyKeyState({
        ...state,
        keyShare,
        shareEpoch: nextEpoch,
        tssSetup: null,
      });
    });
  }

  /**
   * Compare the local share epoch with backend share/backup/active epochs.
   *
   * @returns Whether all remote epochs match the local share epoch.
   */
  async checkKeyShare(): Promise<boolean> {
    const { shareEpoch } = this.#assertState();
    const token = await this.#getProfileToken();
    const check = await checkKeyShareRemote({
      baseURL: this.#cloudURL,
      token,
    });
    return (
      check.latestShareEpoch === shareEpoch &&
      check.latestBackupEpoch === shareEpoch &&
      check.activeEpoch === shareEpoch
    );
  }

  /**
   * Refresh `keyShare` and `shareEpoch` from the active-epoch backend backup.
   * Clears `tssSetup`; `netCreds` and `serverNetId` are unchanged.
   * Serialized with sign and rotate so mid-flight state writes cannot race.
   *
   * @returns Resolves when the local share has been refreshed.
   */
  async syncKeyShare(): Promise<void> {
    return this.#serializeOp(async () => {
      const state = this.#assertState();
      const operation = 'sync-key-share';
      const challenge = await hashApprovalRequest(operation);
      const token = await this.#getProfileTokenForOperation(
        operation,
        challenge,
      );
      const { encryptedKeyShare, epoch } = await loadKeyShareBackup({
        baseURL: this.#cloudURL,
        token,
      });
      const keyShare = await this.#decryptKeyShare(encryptedKeyShare);
      this.#applyKeyState({
        ...state,
        keyShare,
        shareEpoch: epoch,
        tssSetup: null,
      });
    });
  }

  /**
   * Return the single MPC account. The account is created during
   * {@link MpcMoneyKeyring.setup}, not by this method.
   *
   * @param numberOfAccounts - Must be 1 (the only supported value).
   * @returns The address of the existing account.
   * @throws If `numberOfAccounts` is not 1 or the keyring has no account.
   */
  async addAccounts(numberOfAccounts = 1): Promise<Hex[]> {
    if (numberOfAccounts !== 1) {
      throw new Error('MpcMoneyKeyring: supports adding exactly one account');
    }

    const accounts = await this.getAccounts();
    const account = accounts[0];
    if (!account) {
      throw new Error('MpcMoneyKeyring: has no account');
    }

    return [account];
  }

  /**
   * Get the addresses of all accounts in the keyring.
   *
   * @returns The addresses of all accounts in the keyring.
   */
  async getAccounts(): Promise<Hex[]> {
    if (!this.#state) {
      return [];
    }

    if (this.#state.status === 'address-only') {
      return [this.#state.address];
    }

    return [publicKeyToAddressHex(this.#state.keyShare.publicKey)];
  }

  /**
   * Get the public address of the account for the given app key origin.
   *
   * @param address - The address of the account.
   * @param origin - The origin of the app requesting the account.
   * @returns The public address of the account.
   */
  async getAppKeyAddress(address: Hex, origin: string): Promise<Hex> {
    throw new Error(`getAppKeyAddress(${address}, ${origin}): not implemented`);
  }

  /**
   * Sign a personal message using the specified account.
   * This method is compatible with the `personal_sign` RPC method.
   *
   * @param address - The address of the account.
   * @param msgHex - The message to sign.
   * @param _opts - The options for signing the message.
   * @returns The signature of the message.
   */
  async signPersonalMessage(
    address: Hex,
    msgHex: string,
    _opts?: Record<string, unknown>,
  ): Promise<string> {
    // Like the HD keyring (`isHexString`), treat `0x` as empty hex and anything
    // that isn't hex as UTF-8.
    const message = isHexString(msgHex)
      ? msgHex
      : bytesToHex(stringToBytes(msgHex));
    const msgHash = hashPersonalMessage(hexToBytes(message));

    const signature = await this.#signHash(address, msgHash, {
      method: 'signPersonalMessage',
      address,
      message,
    });
    return bytesToHex(signature);
  }

  /**
   * Sign a typed message using the specified account.
   * This method is compatible with the `eth_signTypedData` RPC method.
   *
   * @param address - The address of the account.
   * @param data - The typed data to sign.
   * @param options - The options for signing the message.
   * @returns The signature of the message.
   */
  async signTypedData<
    Version extends SignTypedDataVersion,
    Types extends MessageTypes,
    Options extends { version?: Version },
  >(
    address: Hex,
    data: Version extends 'V1' ? TypedDataV1 : TypedMessage<Types>,
    options?: Options,
  ): Promise<string> {
    const version = parseSignedTypedDataVersion(options);

    const messageHash = getSignedTypedDataHash(data, version);

    const signature = await this.#signHash(address, messageHash, {
      method: 'signTypedData',
      address,
      version,
      data,
    });
    return bytesToHex(signature);
  }

  /**
   * Sign an EIP-7702 authorization using the specified account.
   *
   * @param address - The address of the account.
   * @param authorization - The EIP-7702 authorization to sign.
   * @param _opts - The options for signing the authorization.
   * @returns The signature of the authorization.
   */
  async signEip7702Authorization(
    address: Hex,
    authorization: EIP7702Authorization,
    _opts?: Record<string, unknown>,
  ): Promise<string> {
    const messageHash = new Uint8Array(hashEIP7702Authorization(authorization));
    const [chainId, contractAddress, nonce] = authorization;
    const signature = await this.#signHash(address, messageHash, {
      method: 'signEip7702Authorization',
      address,
      authorization: [chainId, contractAddress as Hex, nonce],
    });
    return bytesToHex(signature);
  }

  async #setupCreate(): Promise<void> {
    const token = await this.#getProfileToken();
    const netCreds = await this.#networkManager.createIdentity();
    const serverNetId = await getNetId({
      baseURL: this.#cloudURL,
      token,
    });

    const nonce = generateSessionNonce();
    await startCreateKey({
      baseURL: this.#cloudURL,
      token,
      clientNetId: netCreds.partyId,
      nonce,
    });

    const netSession = await this.#createNetworkSession(
      netCreds,
      serverNetId,
      nonce,
    );
    let keyShare: CL24ThresholdKey;
    let tssSetup: Uint8Array;
    try {
      const bindings = shareBindings(netCreds.partyId, serverNetId);
      const createKeySession = netSession.createSubsession('dkg-create');
      const tssSetupSession = netSession.createSubsession('tss-setup');
      [keyShare, tssSetup] = await Promise.all([
        this.#dkm.createKey({
          custodians: bindings,
          threshold: SIGNING_THRESHOLD,
          networkSession: createKeySession,
        }),
        this.#tss.setup({
          signers: bindings,
          networkSession: tssSetupSession,
        }),
      ]);
      await waitForDoneStatus(
        netSession,
        serverNetId,
        STATUS_DATA_PERSISTED_PAYLOAD,
      );
    } finally {
      await netSession.disconnect();
    }

    await storeKeyShareBackup({
      baseURL: this.#cloudURL,
      token,
      epoch: INITIAL_SHARE_EPOCH,
      attemptNonce: nonce,
      encryptedKeyShare: await this.#encryptKeyShare(keyShare),
    });

    assertEpochReady(
      await checkKeyShareRemote({
        baseURL: this.#cloudURL,
        token,
      }),
      INITIAL_SHARE_EPOCH,
    );

    await setActiveEpoch({
      baseURL: this.#cloudURL,
      token,
      epoch: INITIAL_SHARE_EPOCH,
    });

    this.#applyKeyState({
      keyShare,
      netCreds,
      serverNetId,
      shareEpoch: INITIAL_SHARE_EPOCH,
      tssSetup,
    });
  }

  /**
   * Import the active share from the backend backup.
   *
   * @param expectedAddress - Address the imported share must match, when the
   * keyring already exposes an account.
   */
  async #setupImport(expectedAddress?: Hex): Promise<void> {
    const netCreds = await this.#networkManager.createIdentity();
    const clientNetId = netCreds.partyId;
    const operation = 'import-key-share';
    const challenge = await hashApprovalRequest(operation, clientNetId);
    const token = await this.#getProfileTokenForOperation(operation, challenge);
    const serverNetId = await getNetId({
      baseURL: this.#cloudURL,
      token,
    });

    const loaded = await loadKeyShareBackup({
      baseURL: this.#cloudURL,
      token,
      clientNetId,
    });
    const keyShare = await this.#decryptKeyShare(loaded.encryptedKeyShare);

    if (expectedAddress !== undefined) {
      const importedAddress = publicKeyToAddressHex(keyShare.publicKey);
      if (!equalAddresses(importedAddress, expectedAddress)) {
        throw new Error(
          'MpcMoneyKeyring: imported key share address does not match expected account',
        );
      }
    }

    await registerClient({
      baseURL: this.#cloudURL,
      token,
      clientNetId,
    });

    this.#applyKeyState({
      keyShare,
      netCreds,
      serverNetId,
      shareEpoch: loaded.epoch,
      tssSetup: null,
    });
  }

  async #getProfileTokenForOperation(
    operation: NonNullable<ProfileTokenOpts['operation']>,
    challenge: Uint8Array,
  ): Promise<string> {
    return this.#getProfileToken({ twoFactor: true, operation, challenge });
  }

  async #signHash(
    address: Hex,
    hash: Uint8Array,
    request: MoneyAccountSignatureRequest,
  ): Promise<Uint8Array> {
    return this.#serializeOp(async () => {
      const state = this.#assertState();
      const { keyShare, netCreds, serverNetId, shareEpoch } = state;
      let { tssSetup } = state;

      const addr = publicKeyToAddressHex(keyShare.publicKey);
      if (!equalAddresses(address, addr)) {
        throw new Error(`account ${address} not found`);
      }

      // The backend decides whether the request requires MFA, so only request
      // a 2FA token once it responds with `mfa_required`.
      let token = await this.#getProfileToken();
      let nonce = generateSessionNonce();
      let signResult = await startSign({
        baseURL: this.#cloudURL,
        token,
        data: hash,
        clientNetId: netCreds.partyId,
        nonce,
        shareEpoch,
        request,
      });
      if (signResult === MFA_REQUIRED_CODE) {
        const operation = 'sign';
        const encodedHash = bytesToBase64(hash);
        const challenge = await hashApprovalRequest(operation, encodedHash);
        token = await this.#getProfileTokenForOperation(operation, challenge);
        nonce = generateSessionNonce();
        signResult = await startSign({
          baseURL: this.#cloudURL,
          token,
          data: hash,
          clientNetId: netCreds.partyId,
          nonce,
          shareEpoch,
        });
        if (signResult === MFA_REQUIRED_CODE) {
          throw new Error('MFA required');
        }
      }

      const netSession = await this.#createNetworkSession(
        netCreds,
        serverNetId,
        nonce,
      );
      const bindings = shareBindings(netCreds.partyId, serverNetId);

      try {
        tssSetup = await this.#ensureTssSetup(
          netSession,
          serverNetId,
          bindings,
          tssSetup,
        );
        this.#applyKeyState({ ...state, tssSetup });

        let ethSignature: Uint8Array;
        try {
          const { signature } = await this.#tss.sign({
            key: keyShare,
            signers: bindings,
            message: hash,
            networkSession: netSession.createSubsession('tss-sign'),
            setup: tssSetup,
          });
          ethSignature = toEthSig(signature, hash, keyShare.publicKey);
        } catch (error) {
          // Any error drops the cached TSS setup. A failed sign may have
          // consumed it, including a transport failure, so the next sign
          // rebuilds setup with the peer instead of reusing it.
          this.#applyKeyState({ ...state, tssSetup: null });
          throw error;
        }
        try {
          await waitForDoneStatus(
            netSession,
            serverNetId,
            STATUS_SIGNING_COMPLETED_PAYLOAD,
          );
        } catch {
          // Signing does not mutate shares, so a late status failure must not drop the signature.
        }
        return ethSignature;
      } finally {
        await netSession.disconnect();
      }
    });
  }

  async #ensureTssSetup(
    netSession: RootNetworkSession,
    peerNetId: PartyId,
    bindings: ShareBinding[],
    storedSetup: Uint8Array | null,
  ): Promise<Uint8Array> {
    const haveSetup = storedSetup !== null;
    netSession.sendMessage(
      peerNetId,
      TSS_HAVE_SETUP_MESSAGE_TYPE,
      new TextEncoder().encode(JSON.stringify({ haveSetup })),
    );
    const peerBytes = await netSession.receiveMessage(
      peerNetId,
      TSS_HAVE_SETUP_MESSAGE_TYPE,
    );
    const peerPayload = JSON.parse(new TextDecoder().decode(peerBytes)) as {
      haveSetup?: unknown;
    };
    const peerHaveSetup = peerPayload.haveSetup === true;
    if (haveSetup && peerHaveSetup) {
      return storedSetup;
    }

    return this.#tss.setup({
      signers: bindings,
      networkSession: netSession.createSubsession('tss-setup'),
    });
  }

  async #createNetworkSession(
    netCreds: CentrifugeIdentity,
    serverNetId: PartyId,
    nonce: string,
  ): Promise<RootNetworkSession> {
    const sessionId = createScopedSessionId(
      [serverNetId, netCreds.partyId],
      nonce,
    );
    return this.#networkManager.createSession(netCreds, sessionId);
  }

  async #deriveBackupEncryptionKey(): Promise<Uint8Array> {
    const mnemonicBytes = await this.#getPrimaryMnemonic();
    const mnemonic = new TextDecoder('utf-8', { fatal: true }).decode(
      Uint8Array.from(mnemonicBytes),
    );
    const root = await KeyRoot.fromMnemonic({
      mnemonic,
    });
    try {
      return await root.deriveSecret({
        purpose: Purpose.MoneyAccountMpcDeviceShareWrappingKey,
        length: 32,
      });
    } finally {
      root.destroy();
    }
  }

  async #encryptKeyShare(keyShare: CL24ThresholdKey): Promise<Uint8Array> {
    const key = await this.#deriveBackupEncryptionKey();
    try {
      const plaintext = new TextEncoder().encode(
        JSON.stringify(this.#serializer.thresholdKey.toJson(keyShare)),
      );
      const iv = globalThis.crypto.getRandomValues(
        new Uint8Array(AES_GCM_IV_LENGTH),
      );
      return await encryptBytes(key, plaintext, iv);
    } finally {
      key.fill(0);
    }
  }

  async #decryptKeyShare(
    encryptedKeyShare: Uint8Array,
  ): Promise<CL24ThresholdKey> {
    const key = await this.#deriveBackupEncryptionKey();
    try {
      const plaintext = await decryptBytes(key, encryptedKeyShare);
      return this.#serializer.thresholdKey.fromJson(
        JSON.parse(new TextDecoder().decode(plaintext)) as Json,
      );
    } finally {
      key.fill(0);
    }
  }

  async #serializeOp<Result>(
    operation: () => Promise<Result>,
  ): Promise<Result> {
    const previous = this.#opQueue;
    let release!: () => void;
    this.#opQueue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await operation();
    } finally {
      release();
    }
  }

  #applyKeyState(state: MpcMoneyKeyringState): void {
    this.#state = {
      status: 'initialized',
      ...state,
    };
  }

  #assertState(): MpcMoneyKeyringState {
    if (this.isReadOnly) {
      throw new Error('MpcMoneyKeyring: read-only, MFA is not available');
    }
    if (!this.#state) {
      throw new Error('Keyring not initialized');
    }
    if (this.#state.status === 'address-only') {
      throw new Error('MpcMoneyKeyring: no key share, run setup first');
    }
    return this.#state;
  }
}
