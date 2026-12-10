import type { ContextModule } from '@ledgerhq/context-module';
import {
  CloseAppCommand,
  DeviceActionStatus,
  DeviceManagementKitBuilder,
  DeviceStatus,
  GetAppAndVersionCommand,
  isSuccessCommandResult,
  OpenAppCommand,
} from '@ledgerhq/device-management-kit';
import type {
  DeviceActionState,
  DeviceManagementKit,
} from '@ledgerhq/device-management-kit';
import type { Signature } from '@ledgerhq/device-signer-kit-ethereum';
import { getDmkErrorFromTag } from '@metamask/hw-wallet-sdk';
import type { Observable } from 'rxjs';
import {
  concat,
  defer,
  firstValueFrom,
  of,
  Subject,
  Subscription,
  timer,
} from 'rxjs';
import {
  catchError,
  distinctUntilChanged,
  endWith,
  filter,
  map,
  switchMap,
} from 'rxjs/operators';

import { createDmkError } from '../errors.js';
import {
  AppConfigurationResponse,
  GetAppNameAndVersionResponse,
  GetPublicKeyParams,
  GetPublicKeyResponse,
  LedgerBridge,
  LedgerSignDelegationAuthorizationParams,
  LedgerSignDelegationAuthorizationResponse,
  LedgerSignMessageParams,
  LedgerSignMessageResponse,
  LedgerSignTransactionParams,
  LedgerSignTransactionResponse,
  LedgerSignTypedDataParams,
  LedgerSignTypedDataResponse,
} from '../ledger-bridge.js';
import type { Transport } from '../ledger-hw-transport.js';
import {
  isDeviceExchangeError,
  translateDmkError,
} from './dmk-error-translator.js';
import { EthGetAppConfigurationCommand } from './eth-get-app-configuration-command.js';
import {
  hexToBytes,
  stripHexPrefix,
  stripPathPrefix,
  toHexString,
} from './internal-utils.js';
import { LedgerDmkTransportMiddleware } from './ledger-dmk-transport-middleware.js';

export type LedgerDmkBridgeOptions = {
  transportFactory: Parameters<DeviceManagementKitBuilder['addTransport']>[0];
  /**
   * Clear-signing context module. Defaults to a module that keeps clear
   * signing but disables Ledger's blind-signing reporting.
   */
  contextModule?: ContextModule;
};

type PublicKeyOutput = Pick<
  GetPublicKeyResponse,
  'address' | 'chainCode' | 'publicKey'
>;

/**
 * LedgerDmkBridge is a bridge between the LedgerKeyring and the
 * LedgerDmkTransportMiddleware.
 * It initializes and manages the DeviceManagementKit internally.
 * The transport factory is injected via constructor, making it platform-agnostic.
 *
 * Clients that need lower-level DMK APIs (beyond the bridge's typed methods)
 * can access the shared instance via {@link LedgerDmkBridge.dmk}.
 */
export class LedgerDmkBridge implements LedgerBridge<LedgerDmkBridgeOptions> {
  readonly #transportMiddleware: LedgerDmkTransportMiddleware;

  readonly #sdk: DeviceManagementKit;

  #opts: LedgerDmkBridgeOptions;

  #isConnected = false;

  #sessionState$ = new Subject<{ connected: boolean }>();

  get onSessionStateChange(): Observable<{ connected: boolean }> {
    return this.#sessionState$.asObservable();
  }

  #sessionSubscription: Subscription | null = null;

  get isDeviceConnected(): boolean {
    return this.#isConnected;
  }

  /**
   * The underlying Ledger Device Management Kit instance owned by this bridge.
   *
   * Use this when a client needs DMK APIs that are not wrapped by the bridge
   * (for example custom commands or session inspection). Prefer bridge methods
   * for signing and app configuration so error translation stays consistent.
   *
   * @returns The shared {@link DeviceManagementKit} instance.
   */
  get dmk(): DeviceManagementKit {
    return this.#sdk;
  }

  constructor(opts: LedgerDmkBridgeOptions) {
    this.#sdk = new DeviceManagementKitBuilder()
      .addTransport(opts.transportFactory)
      .build();
    this.#opts = opts;
    this.#transportMiddleware = new LedgerDmkTransportMiddleware(
      this.#sdk,
      opts.contextModule,
    );
  }

  /**
   * Compatibility shim for the shared {@link LedgerBridge} interface.
   *
   * DMK session setup happens externally via `updateSessionId` or `connect`,
   * so this method is a no-op.
   *
   * @returns A promise that resolves immediately.
   */
  async init(): Promise<void> {
    return undefined;
  }

  /**
   * Destroys the bridge and cleans up resources.
   *
   * Unsubscribes session monitoring, disposes the transport middleware, and
   * completes the session-state subject so all subscribers are released. A
   * fresh subject is installed afterward so the bridge can be reconnected
   * after destroy. State cleanup happens in a `finally` block so the bridge
   * is marked disconnected even when middleware `dispose()` rejects.
   *
   * @returns A promise that resolves when cleanup is complete.
   */
  async destroy(): Promise<void> {
    this.#sessionSubscription?.unsubscribe();
    this.#sessionSubscription = null;

    try {
      await this.#transportMiddleware.dispose();
    } finally {
      this.#isConnected = false;
      this.#sessionState$.next({ connected: false });
      this.#sessionState$.complete();
      this.#sessionState$ = new Subject<{ connected: boolean }>();
    }
  }

  /**
   * Returns the bridge options captured at construction.
   *
   * Compatibility shim for the shared {@link LedgerBridge} interface. The DMK
   * bridge does not use runtime-reconfigurable options; this method exists
   * only to satisfy the interface contract.
   *
   * @returns A promise that resolves with the current bridge options.
   */
  async getOptions(): Promise<LedgerDmkBridgeOptions> {
    return this.#opts;
  }

  /**
   * Replaces the stored bridge options.
   *
   * Compatibility shim for the shared {@link LedgerBridge} interface. Stored
   * options are not re-applied to the underlying DMK instance or transport
   * middleware; the values used at construction time remain in effect.
   *
   * @param opts - The options to set for the bridge.
   * @returns A promise that resolves when options are set.
   */
  async setOptions(opts: LedgerDmkBridgeOptions): Promise<void> {
    this.#opts = opts;
  }

  /**
   * Updates the session ID used for communication.
   *
   * @param sessionId - The session ID from DMK.
   * @returns A promise that resolves with true if the session was updated successfully.
   */
  async updateSessionId(sessionId: string): Promise<boolean> {
    await this.#transportMiddleware.setSessionId(sessionId);
    this.#isConnected = true;
    this.#startSessionMonitoring(sessionId);
    return true;
  }

  /**
   * Starts device discovery for the configured DMK transport.
   *
   * @param args - Optional DMK discovery options.
   * @returns An observable that emits discovered devices.
   */
  startDiscovering(
    ...args: Parameters<LedgerDmkTransportMiddleware['startDiscovering']>
  ): ReturnType<LedgerDmkTransportMiddleware['startDiscovering']> {
    return this.#transportMiddleware.startDiscovering(...args);
  }

  /**
   * Connects to a discovered device using the configured DMK transport.
   *
   * @param args - The DMK connection arguments.
   * @returns The created session ID.
   */
  async connect(
    ...args: Parameters<LedgerDmkTransportMiddleware['connect']>
  ): ReturnType<LedgerDmkTransportMiddleware['connect']> {
    const sessionId = await this.#transportMiddleware.connect(...args);
    this.#isConnected = true;
    this.#startSessionMonitoring(sessionId);

    return sessionId;
  }

  /**
   * Compatibility shim for the shared {@link LedgerBridge} interface.
   *
   * DMK transport selection happens through the injected transport factory
   * at construction time, so this method is a no-op that always succeeds.
   *
   * @param _transportType - The requested transport type (ignored).
   * @returns A promise that resolves with `true`.
   */
  async updateTransportMethod(
    _transportType: string | Transport,
  ): Promise<boolean> {
    return true;
  }

  async openEthApp(): Promise<void> {
    const sessionId = this.#transportMiddleware.getSessionId();
    const result = await this.#sdk.sendCommand({
      sessionId,
      command: new OpenAppCommand({ appName: 'Ethereum' }),
    });

    if (!isSuccessCommandResult(result)) {
      throw this.#toError(result.error);
    }
  }

  async closeApps(): Promise<void> {
    const sessionId = this.#transportMiddleware.getSessionId();
    const result = await this.#sdk.sendCommand({
      sessionId,
      command: new CloseAppCommand(),
    });

    if (!isSuccessCommandResult(result)) {
      throw this.#toError(result.error);
    }
  }

  /**
   * Compatibility shim for the shared {@link LedgerBridge} interface.
   *
   * The Ethereum signer kit automatically opens the Ethereum app before each
   * signing operation via DMK's `CallTaskInAppDeviceAction`, so this method
   * is a no-op that always succeeds.
   *
   * @returns A promise that resolves with `true`.
   */
  async attemptMakeApp(): Promise<boolean> {
    return true;
  }

  /**
   * Retrieves public key/address for a given HD path.
   *
   * @param options0 - The parameters object.
   * @param options0.hdPath - The HD path to derive the public key from.
   * @returns A promise that resolves with the public key response.
   */
  async getPublicKey({
    hdPath,
  }: GetPublicKeyParams): Promise<GetPublicKeyResponse> {
    const { observable } = this.#transportMiddleware
      .getEthSigner()
      .getAddress(stripPathPrefix(hdPath), {
        checkOnDevice: false,
        returnChainCode: true,
      });
    const response =
      await this.#waitForDeviceAction<PublicKeyOutput>(observable);

    return {
      publicKey: response.publicKey,
      address: response.address,
      chainCode: response.chainCode,
    };
  }

  /**
   * Signs an Ethereum transaction.
   *
   * @param options0 - The parameters object.
   * @param options0.tx - The transaction hex string to sign.
   * @param options0.hdPath - The HD path for signing.
   * @returns A promise that resolves with the transaction signature.
   */
  async deviceSignTransaction({
    tx,
    hdPath,
  }: LedgerSignTransactionParams): Promise<LedgerSignTransactionResponse> {
    const { observable } = this.#transportMiddleware
      .getEthSigner()
      .signTransaction(stripPathPrefix(hdPath), hexToBytes(tx));
    const signature = await this.#waitForDeviceAction<Signature>(observable);

    return {
      v: toHexString(signature.v),
      r: stripHexPrefix(signature.r),
      s: stripHexPrefix(signature.s),
    };
  }

  /**
   * Signs a personal message.
   *
   * @param options0 - The parameters object.
   * @param options0.hdPath - The HD path for signing.
   * @param options0.message - The message to sign.
   * @returns A promise that resolves with the message signature.
   */
  async deviceSignMessage({
    hdPath,
    message,
  }: LedgerSignMessageParams): Promise<LedgerSignMessageResponse> {
    const { observable } = this.#transportMiddleware
      .getEthSigner()
      .signMessage(stripPathPrefix(hdPath), hexToBytes(message));
    const signature = await this.#waitForDeviceAction<Signature>(observable);

    return {
      v: signature.v,
      r: stripHexPrefix(signature.r),
      s: stripHexPrefix(signature.s),
    };
  }

  /**
   * Signs EIP-712 typed data.
   *
   * @param options0 - The parameters object.
   * @param options0.hdPath - The HD path for signing.
   * @param options0.message - The typed data message to sign.
   * @returns A promise that resolves with the typed data signature.
   */
  async deviceSignTypedData({
    hdPath,
    message,
  }: LedgerSignTypedDataParams): Promise<LedgerSignTypedDataResponse> {
    const { observable } = this.#transportMiddleware
      .getEthSigner()
      .signTypedData(stripPathPrefix(hdPath), message);
    const signature = await this.#waitForDeviceAction<Signature>(observable);

    return {
      v: signature.v,
      r: stripHexPrefix(signature.r),
      s: stripHexPrefix(signature.s),
    };
  }

  async deviceSignDelegationAuthorization({
    hdPath,
    chainId,
    contractAddress,
    nonce,
  }: LedgerSignDelegationAuthorizationParams): Promise<LedgerSignDelegationAuthorizationResponse> {
    const { observable } = this.#transportMiddleware
      .getEthSigner()
      .signDelegationAuthorization(
        stripPathPrefix(hdPath),
        chainId,
        contractAddress,
        nonce,
      );
    const signature = await this.#waitForDeviceAction<Signature>(observable);

    return {
      v: toHexString(signature.v),
      r: stripHexPrefix(signature.r),
      s: stripHexPrefix(signature.s),
    };
  }

  /**
   * Retrieves the current app name and version.
   *
   * @returns A promise that resolves with the app name and version.
   */
  async getAppNameAndVersion(): Promise<GetAppNameAndVersionResponse> {
    const sessionId = this.#transportMiddleware.getSessionId();
    const command = new GetAppAndVersionCommand();
    const result = await this.#sdk.sendCommand({
      sessionId,
      command,
    });

    if (!isSuccessCommandResult(result)) {
      throw this.#toError(result.error);
    }

    return {
      appName: result.data.name,
      version: result.data.version,
    };
  }

  /**
   * Retrieves the Ethereum app configuration using the eth-specific
   * GetAppConfiguration APDU command (CLA 0xE0, INS 0x06).
   *
   * @returns A promise that resolves with the app configuration.
   */
  async getAppConfiguration(): Promise<AppConfigurationResponse> {
    const sessionId = this.#transportMiddleware.getSessionId();
    const command = new EthGetAppConfigurationCommand();
    const result = await this.#sdk.sendCommand({
      sessionId,
      command,
    });

    if (!isSuccessCommandResult(result)) {
      throw this.#toError(result.error);
    }

    const { data } = result;

    // The `ethapp.adoc` spec for `getAppConfiguration`
    // (https://github.com/LedgerHQ/app-ethereum/blob/develop/doc/ethapp.adoc#get-app-configuration)
    // defines four flag bits. This bridge only consumes three (blind signing,
    // web3 checks enabled, web3 checks opt-in). The fourth — `0x02` *ERC 20
    // Token information needs to be provided externally* — is intentionally
    // mapped to `erc20ProvisioningNecessary: 0` because the rest of the
    // keyring does not implement the `PROVIDE ERC 20 TOKEN INFORMATION`
    // provisioning flow.
    //
    // TODO: The shared `AppConfigurationResponse` interface also requires
    // `starkEnabled` and `starkv2Supported`, which are not exposed by the
    // `getAppConfiguration` APDU at all. They are stubbed to 0 to satisfy
    // the interface contract.
    return {
      arbitraryDataEnabled: data.blindSigningEnabled ? 1 : 0,
      erc20ProvisioningNecessary: 0,
      starkEnabled: 0,
      starkv2Supported: 0,
      version: data.version,
    };
  }

  async #waitForDeviceAction<TOutput>(
    observable: Observable<DeviceActionState<TOutput, unknown, unknown>>,
  ): Promise<TOutput> {
    const state = await firstValueFrom(
      observable.pipe(
        catchError((error: unknown) => {
          throw translateDmkError(error);
        }),
        filter(
          ({ status }) =>
            status === DeviceActionStatus.Completed ||
            status === DeviceActionStatus.Error,
        ),
      ),
    );

    if (state.status === DeviceActionStatus.Completed) {
      return state.output;
    }

    if (state.status === DeviceActionStatus.Error) {
      throw translateDmkError(state.error);
    }

    // Unreachable: the filter above only lets Completed or Error states
    // through. Defensive guard retained for type safety.
    throw new Error('Ledger device action ended without completion.');
  }

  #toError(error: unknown): Error {
    // DMK connection/session errors identified by _tag (e.g.
    // DeviceSessionNotFound, DeviceLockedError) carry no hex APDU code.
    // Resolve them to a HardwareWalletError before falling through.
    const tagResolution = getDmkErrorFromTag(error);
    if (tagResolution) {
      return createDmkError(tagResolution.tag);
    }

    if (isDeviceExchangeError(error)) {
      return translateDmkError(error);
    }

    if (error instanceof Error) {
      return error;
    }

    return new Error('Ledger command failed.');
  }

  /**
   * Monitors the DMK session connection state with exponential backoff retries.
   *
   * This is necessary because the DMK does not emit disconnection events on its
   * own — the bridge must actively poll the session state to detect when a
   * Ledger device is unplugged, the Bluetooth/WUSB link drops, or the session
   * is invalidated. Without this monitoring the keyring would retain a stale
   * `isDeviceConnected = true` and subsequent signing requests would hang or
   * fail with cryptic transport errors.
   *
   * Subscribes to the device session state and emits connection changes through
   * {@link #sessionState$}. On error, retries up to 10 times with exponential
   * backoff (capped at 30 s) and emits a `connected: false` state in between
   * attempts. Once the retry limit is exhausted the stream ends with a final
   * `connected: false`. Duplicate consecutive states are suppressed via
   * `distinctUntilChanged`.
   *
   * Any previous monitoring subscription is cancelled before a new one is created.
   *
   * @param sessionId - The DMK session ID to monitor.
   */
  #startSessionMonitoring(sessionId: string): void {
    this.#sessionSubscription?.unsubscribe();

    const MAX_BACKOFF_MS = 30_000;
    const BASE_DELAY_MS = 1_000;
    const MAX_RETRIES = 10;

    const createMonitoringStream = (
      retryCount = 0,
    ): Observable<{ connected: boolean }> =>
      this.#sdk.getDeviceSessionState({ sessionId }).pipe(
        map((state) => ({
          connected: state.deviceStatus !== DeviceStatus.NOT_CONNECTED,
        })),
        catchError(() => {
          if (retryCount >= MAX_RETRIES) {
            return of({ connected: false });
          }
          const delay = Math.min(
            BASE_DELAY_MS * 2 ** retryCount,
            MAX_BACKOFF_MS,
          );
          return concat(
            of({ connected: false }),
            defer(() =>
              timer(delay).pipe(
                switchMap(() => createMonitoringStream(retryCount + 1)),
              ),
            ),
          );
        }),
        endWith({ connected: false } as { connected: boolean }),
      );

    this.#sessionSubscription = createMonitoringStream()
      .pipe(
        distinctUntilChanged(
          (a: { connected: boolean }, b: { connected: boolean }) =>
            a.connected === b.connected,
        ),
      )
      .subscribe((state) => {
        this.#isConnected = state.connected;
        this.#sessionState$.next(state);
      });
  }
}
