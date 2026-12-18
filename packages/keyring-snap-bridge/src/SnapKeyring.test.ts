import { createCustomCommon, Mainnet } from '@ethereumjs/common';
import { createTx } from '@ethereumjs/tx';
import type { TypedTransaction, TypedTxData } from '@ethereumjs/tx';
import type { Hex } from '@metamask/byte-utils';
import { SignTypedDataVersion } from '@metamask/eth-sig-util';
import type {
  KeyringAccount,
  KeyringExecutionContext,
  EthBaseUserOperation,
  EthUserOperation,
  EthUserOperationPatch,
  AccountBalancesUpdatedEventPayload,
  AccountTransactionsUpdatedEventPayload,
  AccountAssetListUpdatedEventPayload,
  MetaMaskOptions,
  CreateAccountOptions,
  OriginMetadata,
} from '@metamask/keyring-api';
import {
  EthScope,
  BtcAccountType,
  EthAccountType,
  SolAccountType,
  BtcMethod,
  EthMethod,
  SolMethod,
  KeyringEvent,
  BtcScope,
  SolScope,
  KeyringRpcMethod,
  CreateAccountRequestStruct,
  AnyAccountType,
  TrxScope,
  TrxMethod,
  TrxAccountType,
  XlmScope,
  XlmMethod,
  XlmAccountType,
  XrpScope,
  XrpMethod,
  XrpAccountType,
  AccountCreationType,
} from '@metamask/keyring-api';
import { SnapManageAccountsMethod } from '@metamask/keyring-snap-sdk';
import type { JsonRpcRequest } from '@metamask/keyring-utils';
import { Messenger, MOCK_ANY_NAMESPACE } from '@metamask/messenger';
import type {
  MessengerActions,
  MessengerEvents,
  MockAnyNamespace,
} from '@metamask/messenger';
import type { SnapControllerHandleRequestAction } from '@metamask/snaps-controllers';
import type { SnapId } from '@metamask/snaps-sdk';
import type { HandlerType } from '@metamask/snaps-utils';
import { assert } from '@metamask/superstruct';
import type { Json } from '@metamask/type-utils';
import {
  KnownCaipNamespace,
  toCaipChainId,
  createDeferredPromise,
} from '@metamask/utils';
import { v4 as uuid } from 'uuid';

import type { KeyringAccountV1 } from './account.js';
import type { KeyringState, SnapKeyringInternalOptions } from './index.js';
import { getDefaultInternalOptions, SnapKeyring } from './index.js';
import { migrateAccountV1, getScopesForAccountV1 } from './migrations/index.js';
import { PLATFORM_VERSION_FOR_KEYRING_REQUEST_WITH_ORIGIN } from './platform-versions.js';
import type { SnapKeyringMessenger } from './SnapKeyringMessenger.js';

type SnapRpcRequest = Parameters<
  SnapControllerHandleRequestAction['handler']
>[0];

const regexForUUIDInRequiredSyncErrorMessage =
  /Request '[0-9a-fA-F]{8}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{12}' to Snap 'local:snap.mock' is pending and noPending is true/u;

const ETH_4337_METHODS = [
  EthMethod.PatchUserOperation,
  EthMethod.PrepareUserOperation,
  EthMethod.SignUserOperation,
];

const ETH_EOA_METHODS = [
  EthMethod.PersonalSign,
  EthMethod.Sign,
  EthMethod.SignTransaction,
  EthMethod.SignTypedDataV1,
  EthMethod.SignTypedDataV3,
  EthMethod.SignTypedDataV4,
];

/**
 * Removes scopes field from a `KeyringAccount`.
 *
 * @param account - The account.
 * @returns The same account without it's scopes field (becoming a `KeyringAccountV1`.
 */
function noScopes(account: KeyringAccount): KeyringAccountV1 {
  const { scopes, ...accountV1 } = account;

  return accountV1;
}

describe('SnapKeyring', () => {
  let keyring: SnapKeyring;

  const mockMessenger = {
    get: jest.fn(),
    handleRequest: jest.fn(),
    isMinimumPlatformVersion: jest.fn(),
  };

  const mockCallbacks = {
    saveState: jest.fn(),
    addressExists: jest.fn(),
    addAccount: jest.fn(
      async (
        _address,
        _snapId,
        handleUserInput,
        _onceSaved,
        _accountNameSuggestion,
        _displayConfirmation,
      ) => {
        await handleUserInput(true);
        return Promise.resolve();
      },
    ),
    removeAccount: jest.fn(async (address, _snapId, handleUserInput) => {
      await keyring.removeAccount(address);
      await handleUserInput(true);
      return Promise.resolve();
    }),
    redirectUser: jest.fn(async () => Promise.resolve()),
  };

  const snapId = 'local:snap.mock' as SnapId;

  const ethEoaAccount1 = {
    id: 'b05d918a-b37c-497a-bb28-3d15c0d56b7a',
    address: '0xC728514Df8A7F9271f4B7a4dd2Aa6d2D723d3eE3'.toLowerCase(),
    options: {},
    methods: ETH_EOA_METHODS,
    scopes: [EthScope.Eoa],
    type: EthAccountType.Eoa,
  };
  const ethEoaAccount2 = {
    id: '33c96b60-2237-488e-a7bb-233576f3d22f',
    address: '0x34b13912eAc00152bE0Cb409A301Ab8E55739e63'.toLowerCase(),
    options: {},
    methods: ETH_EOA_METHODS,
    scopes: [EthScope.Eoa],
    type: EthAccountType.Eoa,
  };
  const ethEoaAccount3 = {
    id: 'c6697bcf-5710-4751-a1cb-340e4b50617a',
    address: '0xf7bDe8609231033c69E502C08f85153f8A1548F2'.toLowerCase(),
    options: {},
    methods: ETH_EOA_METHODS,
    scopes: [EthScope.Eoa],
    type: EthAccountType.Eoa,
  };
  const ethEoaAccount4 = {
    id: '7e14f1fa-818c-4590-bab5-b19f947559a5',
    address: '0xd7eb71598059D0856cd24DcbeF48a0DB5ffDa4D4'.toLowerCase(),
    options: {},
    methods: ETH_EOA_METHODS,
    scopes: [EthScope.Eoa],
    type: EthAccountType.Eoa,
  };
  const ethErc4337Account = {
    id: 'fc926fff-f515-4eb5-9952-720bbd9b9849',
    address: '0x2f15b30952aebe0ed5fdbfe5bf16fb9ecdb31d9a'.toLowerCase() as Hex,
    options: {},
    methods: ETH_4337_METHODS,
    scopes: [EthScope.Testnet],
    type: EthAccountType.Erc4337,
  };
  const btcAccount = {
    id: '11cffca0-12cc-4779-8f82-23273c062e29',
    address: 'bc1q4degm5k044n9xv3ds7d8l6hfavydte6wn6sesw',
    options: {},
    methods: [...Object.values(BtcMethod)],
    scopes: [BtcScope.Mainnet],
    type: BtcAccountType.P2wpkh,
  };
  const btcAccountP2pkh = {
    ...btcAccount,
    id: '12cffca0-12cc-4779-8f82-23273c062e29',
    address: '1AXaVdPBb6zqrTMb6ebrBb9g3JmeAPGeCF',
    type: BtcAccountType.P2pkh,
  };
  const btcAccountP2sh = {
    ...btcAccount,
    id: '13cffca0-12cc-4779-8f82-23273c062e29',
    address: '3KQPirCGGbVyWJLGuWN6VPC7uLeiarYB7x',
    type: BtcAccountType.P2sh,
  };
  const btcAccountP2tr = {
    ...btcAccount,
    id: '14cffca0-12cc-4779-8f82-23273c062e29',
    address: 'bc1pxfxst7zrkw39vzh0pchq5ey0q7z6u739cudhz5vmg89wa4kyyp9qzrf5sp',
    type: BtcAccountType.P2tr,
  };
  const btcTestnetAccount = {
    id: 'cac9ecb8-94de-442f-8e19-6b2439b2deb1',
    address: 'tb1qqecaw32rvyjgez706t5chpr8gan49wfuk94t3g',
    options: {},
    methods: [...Object.values(BtcMethod)],
    scopes: [BtcScope.Testnet],
    type: BtcAccountType.P2wpkh,
  };
  const solDataAccount = {
    id: '780ee179-5ab5-449d-9c25-34e12c1ada66',
    address: '3d4v35MRK57xM2Nte3E3rTQU1zyXGVrkXJ6FuEjVoKzM',
    options: {},
    methods: [...Object.values(SolMethod)],
    scopes: [SolScope.Mainnet, SolScope.Testnet, SolScope.Devnet],
    type: SolAccountType.DataAccount,
  };

  const trxEoaAccount = {
    id: '890ee179-5ab5-449d-9c25-34e12c1ada67',
    address: 'TJRabPrwbZy45sbavfcjinPJC18kjpRTv8',
    options: {},
    methods: [...Object.values(TrxMethod)],
    scopes: [TrxScope.Mainnet, TrxScope.Nile, TrxScope.Shasta],
    type: TrxAccountType.Eoa,
  };

  const xlmAccount = {
    id: '890ee179-5ab5-449d-9c25-34e12c1ada68',
    address: 'GAKGOF5HPQSMKOJ6L4I2LNTLY6EERIRC7ZB6F7MOAXDLPZ7D5I4NZGNZ',
    options: {},
    methods: [...Object.values(XlmMethod)],
    scopes: [XlmScope.Pubnet, XlmScope.Testnet],
    type: XlmAccountType.Account,
  };

  const xrpAccount = {
    id: '890ee179-5ab5-449d-9c25-34e12c1ada69',
    address: 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh',
    options: {},
    methods: [...Object.values(XrpMethod)],
    scopes: [XrpScope.Mainnet],
    type: XrpAccountType.Account,
  };

  // This is an example generic chain, its scope and address are bogus.

  const anyGenericAccount: KeyringAccount = {
    id: '6131c205-26b5-40a8-9626-4761423bb1d5',
    address: 'test-address-1234',
    options: {},
    methods: [],
    scopes: ['some:chain'],
    type: AnyAccountType.Account,
  };

  // This account can be used to create bad accounts.
  const unknownAccount: KeyringAccount = {
    id: 'b0cd527b-c936-4f6d-b4c0-2b776288a4cf',
    address: '?',
    options: {},
    methods: [],
    // For unknown accounts, we consider them as EVM EOA for now, so just re-use the
    // same scopes.
    scopes: [EthScope.Eoa],
    // This should not be really possible to create such account, but since we potentially
    // migrate data upon the Snap keyring initialization, we want to cover edge-cases
    // like this one to avoid crashing and blocking everything...
    type: 'unknown:type' as KeyringAccount['type'],
  };

  // This account can be used when adding new account to the existing keyring.
  const newEthEoaAccount = {
    id: 'bd63063d-ed58-4b9b-b3da-4282ac2208a8',
    options: {},
    methods: ETH_EOA_METHODS,
    scopes: [EthScope.Eoa],
    type: EthAccountType.Eoa,
    address: '0x6431726eee67570bf6f0cf892ae0a3988f03903f',
  };

  const accounts = [
    ethEoaAccount1,
    ethEoaAccount2,
    ethEoaAccount3,
    ethErc4337Account,
    btcAccount,
    btcAccountP2pkh,
    btcAccountP2sh,
    btcAccountP2tr,
    solDataAccount,
    trxEoaAccount,
    xlmAccount,
    xrpAccount,
    anyGenericAccount,
  ] as const;

  const executionContext: KeyringExecutionContext = {
    chainId: '1',
  };

  // Fake the Messenger and registers all mock actions here:
  const messenger: Messenger<
    MockAnyNamespace,
    MessengerActions<SnapKeyringMessenger>,
    MessengerEvents<SnapKeyringMessenger>
  > = new Messenger({ namespace: MOCK_ANY_NAMESPACE });
  messenger.registerActionHandler('SnapController:getSnap', mockMessenger.get);
  messenger.registerActionHandler(
    'SnapController:handleRequest',
    mockMessenger.handleRequest,
  );
  messenger.registerActionHandler(
    'SnapController:isMinimumPlatformVersion',
    mockMessenger.isMinimumPlatformVersion,
  );

  // Now extracts a messenger for the Snap keyring only.
  const mockSnapKeyringMessenger: SnapKeyringMessenger = new Messenger({
    namespace: 'SnapKeyring',
    parent: messenger,
  });
  messenger.delegate({
    messenger: mockSnapKeyringMessenger,
    actions: [
      'SnapController:getSnap',
      'SnapController:handleRequest',
      'SnapController:isMinimumPlatformVersion',
    ],
  });

  // Allow to map a mocked value for a given keyring RPC method
  const mockMessengerHandleRequest = (
    // We're using `string` here instead of `KeyringRpcMethod` to avoid having to map
    // every RPC methods
    handlers: Record<string, (request: JsonRpcRequest) => unknown>,
  ): void => {
    mockMessenger.handleRequest.mockImplementation(
      async (request: SnapRpcRequest) => {
        // First layer of transport is a Snap RPC request for 'OnKeyringRequest'.
        expect(request.handler).toBe('onKeyringRequest');

        // Second one is for the actual keyring request.
        const keyringRequest = request.request as JsonRpcRequest;
        const requestHandler = handlers[keyringRequest.method];

        if (!requestHandler) {
          throw new Error(
            `Missing handleRequest handler for: ${keyringRequest.method}`,
          );
        }
        return await requestHandler(keyringRequest);
      },
    );
  };

  // Build a keyring RPC request that is being forward to `handleRequest`:
  const mockKeyringRpcRequest = (
    method: KeyringRpcMethod,
    params: JsonRpcRequest['params'],
  ): SnapRpcRequest => ({
    handler: 'onKeyringRequest' as HandlerType,
    origin: 'metamask',
    snapId,
    request: {
      id: expect.any(String),
      jsonrpc: '2.0',
      method,
      params,
    },
  });

  beforeEach(async () => {
    keyring = new SnapKeyring({
      messenger: mockSnapKeyringMessenger,
      callbacks: mockCallbacks,
      isAnyAccountTypeAllowed: true,
    });

    // We do need to return a promise for this method now:
    mockCallbacks.saveState.mockImplementation(async () => {
      return null;
    });
    mockCallbacks.addAccount.mockImplementation(
      async (
        _address,
        _snapId,
        handleUserInput,
        _onceSaved,
        _accountNameSuggestion,
        _internalOptions,
      ) => {
        await handleUserInput(true);
      },
    );

    mockMessenger.get.mockReset();
    mockMessenger.handleRequest.mockReset();
    mockMessenger.isMinimumPlatformVersion.mockReset();
    mockMessenger.isMinimumPlatformVersion.mockReturnValue('999.999.999'); // Assuming the platform is always up-to-date.
    for (const account of accounts) {
      mockMessengerHandleRequest({
        [KeyringRpcMethod.ListAccounts]: () => accounts,
      });
      await keyring.handleKeyringSnapMessage(snapId, {
        method: KeyringEvent.AccountCreated,
        params: { account: account as unknown as KeyringAccount },
      });
    }
  });

  describe('handleKeyringSnapMessage', () => {
    describe('#handleAccountCreated', () => {
      it('creates the account with a lower-cased address for EVM', async () => {
        const account = {
          ...newEthEoaAccount,
          // Even checksummed address will be lower-cased by the bridge.
          address: '0x6431726EEE67570BF6f0Cf892aE0a3988F03903F',
        };

        await keyring.handleKeyringSnapMessage(snapId, {
          method: KeyringEvent.AccountCreated,
          params: {
            account: {
              ...(account as unknown as KeyringAccount),
              id: '56189183-9b89-4ae6-90d9-99d167b28520',
            },
          },
        });
        expect(mockCallbacks.addAccount).toHaveBeenLastCalledWith(
          account.address.toLowerCase(),
          snapId,
          expect.any(Function),
          expect.any(Promise),
          undefined,
          getDefaultInternalOptions(),
        );
      });

      it('creates the account without updating the address for non-EVM', async () => {
        const nonEvmAccount = {
          id: 'b05d918a-b37c-497a-bb28-3d15c0d56b7a',
          options: {},
          methods: [...Object.values(SolMethod)],
          type: SolAccountType.DataAccount,
          scopes: ['solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp'],
          address: '4k3s6XreQwU9Jht6FzZt8c5yDGrNo8tZ9pGE6S5YjowM',
        };
        await keyring.handleKeyringSnapMessage(snapId, {
          method: KeyringEvent.AccountCreated,
          params: {
            account: {
              ...(nonEvmAccount as unknown as KeyringAccount),
              id: '56189183-9b89-4ae6-90d9-99d167b28520',
            },
          },
        });
        expect(mockCallbacks.addAccount).toHaveBeenLastCalledWith(
          nonEvmAccount.address,
          snapId,
          expect.any(Function),
          expect.any(Promise),
          undefined,
          getDefaultInternalOptions(),
        );
      });

      it('is idempotent', async () => {
        const account = {
          ...newEthEoaAccount,
          // Even checksummed address will be lower-cased by the bridge.
          address: '0x6431726EEE67570BF6f0Cf892aE0a3988F03903F',
        };

        const createAccount = async (): Promise<Json> =>
          await keyring.handleKeyringSnapMessage(snapId, {
            method: KeyringEvent.AccountCreated,
            params: {
              account: {
                ...(account as unknown as KeyringAccount),
                id: '56189183-9b89-4ae6-90d9-99d167b28520',
              },
            },
          });

        // Initial creation which will call `addAccount`.
        await createAccount();

        // Another mock to check if `addAccount` is called again.
        const mockAddAccount = jest.fn();
        // NOTE: It's ok to change the implementation here because we should not call
        // the `addAccount` callback again anyway.
        mockCallbacks.addAccount.mockImplementation(() => mockAddAccount());

        // Trying to create the same account again will not call `addAccount` (noop).
        await createAccount();
        expect(mockAddAccount).not.toHaveBeenCalled();
      });

      it('cannot add an account that already exists (address)', async () => {
        mockCallbacks.addressExists.mockResolvedValue(true);
        await expect(
          keyring.handleKeyringSnapMessage(snapId, {
            method: KeyringEvent.AccountCreated,
            params: {
              account: {
                ...(ethEoaAccount1 as unknown as KeyringAccount),
                // Use a non-registered ID but an existing address to avoid triggering
                // idempotency logic.
                id: '7d82d1ff-a070-4554-b4a6-2f0c937d058b',
              },
            },
          }),
        ).rejects.toThrow(
          `Account address '${ethEoaAccount1.address}' already exists`,
        );
      });

      it('cannot add an account that already exists (ID)', async () => {
        mockCallbacks.addressExists.mockResolvedValue(false);
        await expect(
          keyring.handleKeyringSnapMessage(snapId, {
            method: KeyringEvent.AccountCreated,
            params: {
              account: {
                ...(ethEoaAccount1 as unknown as KeyringAccount),
                address: ethEoaAccount2.address,
              },
            },
          }),
        ).rejects.toThrow(`Account '${ethEoaAccount1.id}' already exists`);
      });

      it('cannot add an account that already exists (ID owned by another Snap', async () => {
        await expect(
          keyring.handleKeyringSnapMessage('a-different-snap-id' as SnapId, {
            method: KeyringEvent.AccountCreated,
            params: {
              account: { ...(ethEoaAccount1 as unknown as KeyringAccount) },
            },
          }),
        ).rejects.toThrow(`Account '${ethEoaAccount1.id}' already exists`);
      });

      describe('with options', () => {
        it.each([
          [
            'handles account creation with accountNameSuggestion',
            { ...ethEoaAccount1 },
            'New Account',
            undefined,
            undefined,
          ],
          [
            'handles account creation with displayConfirmation',
            { ...ethEoaAccount2 },
            undefined,
            false,
            undefined,
          ],
          [
            'handles account creation with both accountNameSuggestion and displayConfirmation',
            { ...ethEoaAccount3 },
            'New Account',
            false,
            undefined,
          ],
          [
            'handles account creation with both accountNameSuggestion and displayAccountNameSuggestion',
            { ...ethEoaAccount4 },
            'New Account',
            false,
            false,
          ],
        ])(
          '%s',
          async (
            _description,
            account,
            accountNameSuggestion,
            displayConfirmation,
            displayAccountNameSuggestion,
          ) => {
            // Reset mock
            mockCallbacks.addAccount.mockClear();
            // Reset the keyring so it's empty.
            keyring = new SnapKeyring({
              messenger: mockSnapKeyringMessenger,
              callbacks: mockCallbacks,
            });

            const params = {
              account,
              ...(accountNameSuggestion !== undefined && {
                accountNameSuggestion,
              }),
              // Those flags have now been deprecated, but some older Snaps might emit them, so we
              // must accept/parse them `AccountCreated` without throwing any `superstruct` error.
              ...(displayConfirmation !== undefined && { displayConfirmation }),
              ...(displayAccountNameSuggestion !== undefined && {
                displayAccountNameSuggestion,
              }),
            };

            await keyring.handleKeyringSnapMessage(snapId, {
              method: KeyringEvent.AccountCreated,
              params,
            });

            const defaultOptions = getDefaultInternalOptions();
            expect(mockCallbacks.addAccount).toHaveBeenCalledWith(
              account.address.toLowerCase(),
              snapId,
              expect.any(Function),
              expect.any(Promise),
              accountNameSuggestion,
              {
                displayConfirmation:
                  displayConfirmation ?? defaultOptions.displayConfirmation,
                displayAccountNameSuggestion:
                  displayAccountNameSuggestion ??
                  defaultOptions.displayAccountNameSuggestion,
                // This one is not overloaded, so use the defaults here.
                setSelectedAccount: defaultOptions.setSelectedAccount,
              },
            );
          },
        );
      });

      it('creates an account and registers it properly', async () => {
        // Reset the keyring so it's empty.
        keyring = new SnapKeyring({
          messenger: mockSnapKeyringMessenger,
          callbacks: mockCallbacks,
        });

        const account = ethEoaAccount1;
        await keyring.handleKeyringSnapMessage(snapId, {
          method: KeyringEvent.AccountCreated,
          params: {
            account,
          },
        });

        const keyringAccounts = keyring.listAccounts();
        expect(keyringAccounts.length).toBeGreaterThan(0);
        expect(keyringAccounts[0]).toStrictEqual({
          ...account,
          metadata: expect.any(Object),
        });
      });

      it('creates an EOA account and set a default scopes if not provided', async () => {
        // Reset the keyring so it's empty.
        keyring = new SnapKeyring({
          messenger: mockSnapKeyringMessenger,
          callbacks: mockCallbacks,
        });

        // Omit `scopes` from `account`.
        const account = noScopes(ethEoaAccount1);
        await keyring.handleKeyringSnapMessage(snapId, {
          method: KeyringEvent.AccountCreated,
          params: {
            account: account as unknown as KeyringAccount,
          },
        });

        const keyringAccounts = keyring.listAccounts();
        expect(keyringAccounts.length).toBeGreaterThan(0);
        expect(keyringAccounts[0]).toStrictEqual({
          ...account,
          metadata: expect.any(Object),
          // By default, new EVM accounts will have this scopes if it not provided
          // during the account creation flow.
          scopes: [EthScope.Eoa],
        });
      });

      it('creating a non-EVM account with the no scope will throw an error', async () => {
        // Reset the keyring so it's empty.
        keyring = new SnapKeyring({
          messenger: mockSnapKeyringMessenger,
          callbacks: mockCallbacks,
        });

        // Omit `scopes` from non-EVM `account`.
        const account = noScopes(btcAccount);
        await expect(
          keyring.handleKeyringSnapMessage(snapId, {
            method: KeyringEvent.AccountCreated,
            params: {
              account,
            },
          }),
        ).rejects.toThrow(
          'At path: scopes -- Expected an array value, but received: undefined',
        );
      });

      it('receives an account balances update event and re-publish it to the messenger', async () => {
        const mockPublishedEventCallback = jest.fn();
        mockSnapKeyringMessenger.subscribe(
          'SnapKeyring:accountBalancesUpdated',
          mockPublishedEventCallback,
        );

        const account = ethEoaAccount1;
        const event: AccountBalancesUpdatedEventPayload = {
          balances: {
            [account.id]: {
              'bip122:000000000019d6689c085ae165831e93/slip44:0': {
                amount: '0.1',
                unit: 'BTC',
              },
            },
          },
        };

        await keyring.handleKeyringSnapMessage(snapId, {
          method: KeyringEvent.AccountBalancesUpdated,
          params: event,
        });
        expect(mockPublishedEventCallback).toHaveBeenCalledWith(event);
      });

      it('filters bad accounts from an account balances update event', async () => {
        const mockPublishedEventCallback = jest.fn();
        mockSnapKeyringMessenger.subscribe(
          'SnapKeyring:accountBalancesUpdated',
          mockPublishedEventCallback,
        );
        const consoleSpy = jest.spyOn(console, 'warn').mockImplementation();

        const account = ethEoaAccount1;
        const update = {
          'bip122:000000000019d6689c085ae165831e93/slip44:0': {
            amount: '0.1',
            unit: 'BTC',
          },
        };
        const event: AccountBalancesUpdatedEventPayload = {
          balances: {
            [account.id]: update,
          },
        };
        const badEvent: AccountBalancesUpdatedEventPayload = {
          ...event,
          balances: {
            ...event.balances,
            // This account is not part of the Snap keyring, and thus, does
            // not belong to any Snap.
            [unknownAccount.id]: update,
          },
        };

        await keyring.handleKeyringSnapMessage(snapId, {
          method: KeyringEvent.AccountBalancesUpdated,
          params: badEvent,
        });
        expect(mockPublishedEventCallback).toHaveBeenCalledWith(event);
        expect(consoleSpy).toHaveBeenCalledWith(
          `SnapKeyring - SnapKeyring:accountBalancesUpdated - Found an unknown account ID "${unknownAccount.id}" for Snap ID "${snapId}". Skipping.`,
        );
      });

      it('receives an transactions update event and re-publish it to the messenger', async () => {
        const mockPublishedEventCallback = jest.fn();
        mockSnapKeyringMessenger.subscribe(
          'SnapKeyring:accountTransactionsUpdated',
          mockPublishedEventCallback,
        );

        const account = ethEoaAccount1;
        const event: AccountTransactionsUpdatedEventPayload = {
          transactions: {
            [account.id]: [
              {
                id: 'f5d8ee39a430901c91a5917b9f2dc19d6d1a0e9cea205b009ca73dd04470b9a6',
                timestamp: null,
                chain: 'eip155:1',
                status: 'submitted',
                type: 'receive',
                account: '5cd17616-ea18-4d72-974f-6dbaa3c56d15',
                from: [],
                to: [],
                fees: [
                  {
                    type: 'base',
                    asset: {
                      fungible: true,
                      type: 'eip155:1/slip44:60',
                      unit: 'ETH',
                      amount: '0.0001',
                    },
                  },
                  {
                    type: 'priority',
                    asset: {
                      fungible: true,
                      type: 'eip155:1/slip44:60',
                      unit: 'ETH',
                      amount: '0.0001',
                    },
                  },
                ],
                events: [],
              },
            ],
          },
        };

        await keyring.handleKeyringSnapMessage(snapId, {
          method: KeyringEvent.AccountTransactionsUpdated,
          params: event,
        });
        expect(mockPublishedEventCallback).toHaveBeenCalledWith(event);
      });

      it('filters bad accounts from a transactions update event', async () => {
        const mockPublishedEventCallback = jest.fn();
        mockSnapKeyringMessenger.subscribe(
          'SnapKeyring:accountTransactionsUpdated',
          mockPublishedEventCallback,
        );
        const consoleSpy = jest.spyOn(console, 'warn').mockImplementation();

        const account = ethEoaAccount1;
        const update = [
          {
            id: 'f5d8ee39a430901c91a5917b9f2dc19d6d1a0e9cea205b009ca73dd04470b9a6',
            timestamp: null,
            chain: 'eip155:1',
            status: 'submitted',
            type: 'receive',
            account: '5cd17616-ea18-4d72-974f-6dbaa3c56d15',
            from: [],
            to: [],
            fees: [
              {
                type: 'base',
                asset: {
                  fungible: true,
                  type: 'eip155:1/slip44:60',
                  unit: 'ETH',
                  amount: '0.0001',
                },
              },
              {
                type: 'priority',
                asset: {
                  fungible: true,
                  type: 'eip155:1/slip44:60',
                  unit: 'ETH',
                  amount: '0.0001',
                },
              },
            ],
            events: [],
          },
        ];
        const event = {
          transactions: {
            [account.id]: update,
          },
        };
        const badEvent = {
          ...event,
          transactions: {
            ...event.transactions,
            [unknownAccount.id]: update,
          },
        };

        await keyring.handleKeyringSnapMessage(snapId, {
          method: KeyringEvent.AccountTransactionsUpdated,
          params: badEvent,
        });
        expect(mockPublishedEventCallback).toHaveBeenCalledWith(event);
        expect(consoleSpy).toHaveBeenCalledWith(
          `SnapKeyring - SnapKeyring:accountTransactionsUpdated - Found an unknown account ID "${unknownAccount.id}" for Snap ID "${snapId}". Skipping.`,
        );
      });

      it('receives an asset list update event and re-publish it to the messenger', async () => {
        const mockPublishedEventCallback = jest.fn();
        mockSnapKeyringMessenger.subscribe(
          'SnapKeyring:accountAssetListUpdated',
          mockPublishedEventCallback,
        );

        const account = ethEoaAccount1;
        const event: AccountAssetListUpdatedEventPayload = {
          assets: {
            [account.id]: {
              added: ['bip122:000000000019d6689c085ae165831e93/slip44:0'],
              removed: ['bip122:000000000933ea01ad0ee984209779ba/slip44:0'],
            },
          },
        };

        await keyring.handleKeyringSnapMessage(snapId, {
          method: KeyringEvent.AccountAssetListUpdated,
          params: event,
        });
        expect(mockPublishedEventCallback).toHaveBeenCalledWith(event);
      });

      it('filters bad accounts from a asset list update event', async () => {
        const mockPublishedEventCallback = jest.fn();
        mockSnapKeyringMessenger.subscribe(
          'SnapKeyring:accountAssetListUpdated',
          mockPublishedEventCallback,
        );
        const consoleSpy = jest.spyOn(console, 'warn').mockImplementation();

        const account = ethEoaAccount1;
        const update = {
          added: ['bip122:000000000019d6689c085ae165831e93/slip44:0'],
          removed: ['bip122:000000000933ea01ad0ee984209779ba/slip44:0'],
        };
        const event = {
          assets: {
            [account.id]: update,
          },
        };
        const badEvent = {
          ...event,
          assets: {
            ...event.assets,
            [unknownAccount.id]: update,
          },
        };

        await keyring.handleKeyringSnapMessage(snapId, {
          method: KeyringEvent.AccountAssetListUpdated,
          params: badEvent,
        });
        expect(mockPublishedEventCallback).toHaveBeenCalledWith(event);
        expect(consoleSpy).toHaveBeenCalledWith(
          `SnapKeyring - SnapKeyring:accountAssetListUpdated - Found an unknown account ID "${unknownAccount.id}" for Snap ID "${snapId}". Skipping.`,
        );
      });

      it('saves to the state asynchronously', async () => {
        // We simulate a long running `saveState`
        const deferred = createDeferredPromise();
        const saveStateContext = {
          called: false,
          returned: false,
        };
        mockCallbacks.saveState.mockImplementation(async () => {
          saveStateContext.called = true;
          await deferred.promise;
          saveStateContext.returned = true;
        });

        const account = newEthEoaAccount;
        const result = await keyring.handleKeyringSnapMessage(snapId, {
          method: KeyringEvent.AccountCreated,
          params: {
            account: {
              ...(account as unknown as KeyringAccount),
              id: account.id,
            },
          },
        });
        expect(result).toBeNull(); // Yes the result of `AccountCreated` is `null`.

        // After reaching that point, the `AccountCreated` has resumed, so the Snap
        // will be resuming its execution. However, the account is still not created
        // on the Snap keyring state, since the `saveState` is still "pending".

        // Now we can resolve, and finalize the `saveState` call.
        expect(saveStateContext.called).toBe(true);
        expect(saveStateContext.returned).toBe(false);
        deferred.resolve();
        await deferred.promise;
        expect(saveStateContext.returned).toBe(true);
      });

      it('deletes the account if we cannot save it on the state', async () => {
        const stateError = new Error('Could not persist to the state');

        mockCallbacks.saveState.mockImplementation(async () => {
          return Promise.reject(stateError);
        });
        mockCallbacks.addAccount.mockImplementation(
          async (
            _address,
            _snapId,
            handleUserInput,
            onceSaved,
            _accountNameSuggestion,
            _displayConfirmation,
          ) => {
            await handleUserInput(true);
            // Make sure the error is being forwarded to the `onceSaved` promise.
            // NOTE: We also have to use this rejected value, otherwise `jest` will ends up
            // with an error (probably cause this goes to the unhandled error handler?).
            await expect(onceSaved).rejects.toThrow(stateError);
          },
        );

        mockMessengerHandleRequest({
          // Will be called, since the Snap keyring state cannot be persisted.
          [KeyringRpcMethod.DeleteAccount]: () => null,
        });

        const account = newEthEoaAccount;
        await keyring.handleKeyringSnapMessage(snapId, {
          method: KeyringEvent.AccountCreated,
          params: {
            account: {
              ...(account as unknown as KeyringAccount),
              id: account.id,
            },
          },
        });
        expect(mockCallbacks.addAccount).toHaveBeenLastCalledWith(
          account.address.toLowerCase(),
          snapId,
          expect.any(Function),
          expect.any(Promise),
          undefined, // accountNameSuggestion
          getDefaultInternalOptions(),
        );
        expect(mockMessenger.handleRequest).toHaveBeenLastCalledWith({
          handler: 'onKeyringRequest',
          origin: 'metamask',
          snapId,
          request: {
            id: expect.any(String),
            jsonrpc: '2.0',
            method: 'keyring_deleteAccount',
            params: {
              id: account.id,
            },
          },
        });
      });
    });

    describe('#handleAccountUpdated', () => {
      it('updates the methods of an account', async () => {
        // Return the updated list of accounts when the keyring requests it.
        mockMessenger.handleRequest.mockResolvedValue([
          { ...ethEoaAccount1, methods: [] },
          { ...ethEoaAccount2 },
        ]);

        expect(
          await keyring.handleKeyringSnapMessage(snapId, {
            method: KeyringEvent.AccountUpdated,
            params: { account: { ...ethEoaAccount1, methods: [] } },
          }),
        ).toBeNull();

        const keyringAccounts = keyring.listAccounts();
        expect(keyringAccounts.length).toBeGreaterThan(0);
        expect(keyringAccounts[0]?.methods).toStrictEqual([]);
      });

      it('returns null after successfully updating an account', async () => {
        const result = await keyring.handleKeyringSnapMessage(snapId, {
          method: KeyringEvent.AccountUpdated,
          params: { account: ethEoaAccount1 as unknown as KeyringAccount },
        });
        expect(mockCallbacks.saveState).toHaveBeenCalled();
        expect(result).toBeNull();
      });

      it("cannot update an account that doesn't exist", async () => {
        await expect(
          keyring.handleKeyringSnapMessage(snapId, {
            method: KeyringEvent.AccountUpdated,
            params: {
              account: {
                ...(ethEoaAccount1 as unknown as KeyringAccount),
                id: '0b3551da-1685-4750-ad4c-01fc3a9e90b1',
              },
            },
          }),
        ).rejects.toThrow(
          "Account '0b3551da-1685-4750-ad4c-01fc3a9e90b1' not found",
        );
      });

      it('cannot change the address of an account', async () => {
        await expect(
          keyring.handleKeyringSnapMessage(snapId, {
            method: KeyringEvent.AccountUpdated,
            params: {
              account: {
                ...(ethEoaAccount1 as unknown as KeyringAccount),
                address: ethEoaAccount2.address,
              },
            },
          }),
        ).rejects.toThrow(
          "Cannot change address of account 'b05d918a-b37c-497a-bb28-3d15c0d56b7a'",
        );
      });

      it('cannot update an account owned by another Snap', async () => {
        await expect(
          keyring.handleKeyringSnapMessage('invalid-snap-id' as SnapId, {
            method: KeyringEvent.AccountUpdated,
            params: {
              account: {
                ...(ethEoaAccount1 as unknown as KeyringAccount),
              },
            },
          }),
        ).rejects.toThrow(
          "SnapKeyring - Received a message for an unknown snap keyring 'invalid-snap-id'",
        );
      });

      it('fails when the EthMethod is not supported after update', async () => {
        // Update first account to remove `EthMethod.PersonalSign`
        let updatedMethods: EthMethod[] = Object.values(ETH_EOA_METHODS).filter(
          (method) => method !== EthMethod.PersonalSign,
        );
        expect(
          await keyring.handleKeyringSnapMessage(snapId, {
            method: KeyringEvent.AccountUpdated,
            params: {
              account: {
                ...ethEoaAccount1,
                methods: updatedMethods,
              },
            },
          }),
        ).toBeNull();
        expect(keyring.listAccounts()[0]?.methods).toStrictEqual(
          updatedMethods,
        );
        await expect(
          keyring.signPersonalMessage(ethEoaAccount1.address, 'hello'),
        ).rejects.toThrow(
          `Method '${EthMethod.PersonalSign}' not supported for account ${ethEoaAccount1.address}`,
        );
        // Restore `EthMethod.PersonalSign` and remove `EthMethod.SignTransaction`
        updatedMethods = Object.values(ETH_EOA_METHODS).filter(
          (method) => method !== EthMethod.SignTransaction,
        );
        expect(
          await keyring.handleKeyringSnapMessage(snapId, {
            method: KeyringEvent.AccountUpdated,
            params: {
              account: {
                ...ethEoaAccount1,
                methods: updatedMethods,
              },
            },
          }),
        ).toBeNull();
        expect(keyring.listAccounts()[0]?.methods).toStrictEqual(
          updatedMethods,
        );
        const mockTx: TypedTxData = {
          data: '0x0',
          gasLimit: '0x26259fe',
          gasPrice: '0x1',
          nonce: '0xfffffffe',
          to: '0xccccccccccccd000000000000000000000000000',
          value: '0x1869e',
          chainId: '0x1',
          type: '0x00',
        };
        const tx = createTx(mockTx);
        await expect(
          keyring.signTransaction(ethEoaAccount1.address, tx),
        ).rejects.toThrow(
          `Method '${EthMethod.SignTransaction}' not supported for account ${ethEoaAccount1.address}`,
        );
      });

      it('updates an EOA account and set a default scopes if not provided', async () => {
        // Omit `scopes` from `account`.
        const account = noScopes(ethEoaAccount1);

        // Return the updated list of accounts when the keyring requests it.
        mockMessenger.handleRequest.mockResolvedValue([{ ...account }]);

        expect(
          await keyring.handleKeyringSnapMessage(snapId, {
            method: KeyringEvent.AccountUpdated,
            params: { account },
          }),
        ).toBeNull();

        const keyringAccounts = keyring.listAccounts();
        expect(keyringAccounts.length).toBeGreaterThan(0);
        expect(keyringAccounts[0]?.scopes).toStrictEqual([EthScope.Eoa]);
      });

      it('updates a ERC4337 account with the no scope will throw an error', async () => {
        // Omit `scopes` from non-EVM `account`.
        const account = noScopes(ethErc4337Account);

        // Return the updated list of accounts when the keyring requests it.
        mockMessenger.handleRequest.mockResolvedValue([{ ...account }]);

        await expect(
          keyring.handleKeyringSnapMessage(snapId, {
            method: KeyringEvent.AccountUpdated,
            params: { account },
          }),
        ).rejects.toThrow(
          'At path: scopes -- Expected an array value, but received: undefined',
        );
      });

      it('updates a non-EVM account with the no scope will throw an error', async () => {
        // Omit `scopes` from non-EVM `account`.
        const account = noScopes(btcAccount);

        // Return the updated list of accounts when the keyring requests it.
        mockMessenger.handleRequest.mockResolvedValue([{ ...account }]);

        await expect(
          keyring.handleKeyringSnapMessage(snapId, {
            method: KeyringEvent.AccountUpdated,
            params: { account },
          }),
        ).rejects.toThrow(
          'At path: scopes -- Expected an array value, but received: undefined',
        );
      });
    });

    describe('#handleAccountDeleted', () => {
      it('removes an account', async () => {
        mockMessenger.handleRequest.mockResolvedValue(null);
        mockCallbacks.removeAccount.mockImplementation(
          async (address, _snapId, handleUserInput) => {
            await keyring.removeAccount(address);
            await handleUserInput(true);
          },
        );

        await keyring.handleKeyringSnapMessage(snapId, {
          method: KeyringEvent.AccountDeleted,
          params: { id: ethEoaAccount1.id },
        });
        expect(await keyring.getAccounts()).toStrictEqual([
          ethEoaAccount2.address.toLowerCase(),
          ethEoaAccount3.address.toLowerCase(),
          ethErc4337Account.address.toLowerCase(),
          btcAccount.address,
          btcAccountP2pkh.address,
          btcAccountP2sh.address,
          btcAccountP2tr.address,
          solDataAccount.address,
          trxEoaAccount.address,
          xlmAccount.address,
          xrpAccount.address,
          anyGenericAccount.address,
        ]);
      });

      it('cannot delete an account owned by another Snap', async () => {
        await expect(
          keyring.handleKeyringSnapMessage('invalid-snap-id' as SnapId, {
            method: KeyringEvent.AccountDeleted,
            params: { id: ethEoaAccount1.id },
          }),
        ).rejects.toThrow(
          "SnapKeyring - Received a message for an unknown snap keyring 'invalid-snap-id'",
        );
        expect(await keyring.getAccounts()).toStrictEqual([
          ethEoaAccount1.address.toLowerCase(),
          ethEoaAccount2.address.toLowerCase(),
          ethEoaAccount3.address.toLowerCase(),
          ethErc4337Account.address.toLowerCase(),
          btcAccount.address,
          btcAccountP2pkh.address,
          btcAccountP2sh.address,
          btcAccountP2tr.address,
          solDataAccount.address,
          trxEoaAccount.address,
          xlmAccount.address,
          xrpAccount.address,
          anyGenericAccount.address,
        ]);
      });

      it('returns null when removing an account that does not exist', async () => {
        mockCallbacks.removeAccount.mockImplementation(async (address) => {
          await keyring.removeAccount(address);
        });

        expect(
          await keyring.handleKeyringSnapMessage(snapId, {
            method: KeyringEvent.AccountDeleted,
            params: { id: 'bcda5b5f-098f-4706-919b-ee919402f0dd' },
          }),
        ).toBeNull();
      });

      it('throws an error if the removeAccount callback fails', async () => {
        mockCallbacks.removeAccount.mockImplementation(
          async (_address, _snapId, _handleUserInput) => {
            throw new Error('Some error occurred while removing account');
          },
        );

        await expect(
          keyring.handleKeyringSnapMessage(snapId, {
            method: KeyringEvent.AccountDeleted,
            params: { id: ethEoaAccount1.id },
          }),
        ).rejects.toThrow('Some error occurred while removing account');
      });
    });

    describe('#handleRequestApproved', () => {
      it('approves an async request', async () => {
        mockMessenger.handleRequest.mockResolvedValue({
          pending: true,
        });
        const requestPromise = keyring.signPersonalMessage(
          ethEoaAccount1.address,
          'hello',
        );

        const { calls } = mockMessenger.handleRequest.mock;
        const requestId = calls[calls.length - 1][0].request.params.id;
        await keyring.handleKeyringSnapMessage(snapId, {
          method: KeyringEvent.RequestApproved,
          params: {
            id: requestId,
            result: '0x123',
          },
        });
        expect(await requestPromise).toBe('0x123');
      });

      it("fails to approve a request that doesn't exist", async () => {
        const responsePromise = keyring.handleKeyringSnapMessage(snapId, {
          method: KeyringEvent.RequestApproved,
          params: {
            id: 'b59b5449-5517-4622-99f2-82670cc7f3f3',
            result: '0x123',
          },
        });
        await expect(responsePromise).rejects.toThrow(
          "Request 'b59b5449-5517-4622-99f2-82670cc7f3f3' not found",
        );
      });

      it("cannot approve another Snap's request", async () => {
        mockMessenger.handleRequest.mockResolvedValue({
          pending: true,
        });
        // eslint-disable-next-line no-void
        void keyring.signPersonalMessage(ethEoaAccount1.address, 'hello');

        const { calls } = mockMessenger.handleRequest.mock;
        const requestId: string = calls[calls.length - 1][0].request.params.id;
        await expect(
          keyring.handleKeyringSnapMessage('another-snap-id' as SnapId, {
            method: KeyringEvent.RequestApproved,
            params: { id: requestId, result: '0x1234' },
          }),
        ).rejects.toThrow(
          "SnapKeyring - Received a message for an unknown snap keyring 'another-snap-id'",
        );
      });

      it('fails to approve a request that failed when submitted', async () => {
        mockMessenger.handleRequest.mockRejectedValue(new Error('error'));
        const mockMessage = 'Hello World!';
        await expect(
          keyring.signPersonalMessage(ethEoaAccount1.address, mockMessage),
        ).rejects.toThrow('error');

        const { calls } = mockMessenger.handleRequest.mock;
        const requestId = calls[calls.length - 1][0].request.params.id;
        const responsePromise = keyring.handleKeyringSnapMessage(snapId, {
          method: KeyringEvent.RequestApproved,
          params: {
            id: requestId,
            result: '0x123',
          },
        });
        await expect(responsePromise).rejects.toThrow(
          `Request '${requestId as string}' not found`,
        );
      });
    });

    describe('#handleRequestRejected', () => {
      it('rejects an async request', async () => {
        mockMessenger.handleRequest.mockResolvedValue({
          pending: true,
        });
        const requestPromise = keyring.signPersonalMessage(
          ethEoaAccount1.address,
          'hello',
        );

        const { calls } = mockMessenger.handleRequest.mock;
        const requestId = calls[calls.length - 1][0].request.params.id;
        await keyring.handleKeyringSnapMessage(snapId, {
          method: KeyringEvent.RequestRejected,
          params: { id: requestId },
        });
        await expect(requestPromise).rejects.toThrow(
          'Request rejected by user or snap.',
        );
      });

      it("fails to reject a request that doesn't exist", async () => {
        const responsePromise = keyring.handleKeyringSnapMessage(snapId, {
          method: KeyringEvent.RequestRejected,
          params: {
            id: 'b59b5449-5517-4622-99f2-82670cc7f3f3',
          },
        });
        await expect(responsePromise).rejects.toThrow(
          "Request 'b59b5449-5517-4622-99f2-82670cc7f3f3' not found",
        );
      });

      it("cannot reject another Snap's request", async () => {
        mockMessenger.handleRequest.mockResolvedValue({
          pending: true,
        });
        // eslint-disable-next-line no-void
        void keyring.signPersonalMessage(ethEoaAccount1.address, 'hello');

        const { calls } = mockMessenger.handleRequest.mock;
        const requestId: string = calls[calls.length - 1][0].request.params.id;
        await expect(
          keyring.handleKeyringSnapMessage('another-snap-id' as SnapId, {
            method: KeyringEvent.RequestRejected,
            params: { id: requestId },
          }),
        ).rejects.toThrow(
          "SnapKeyring - Received a message for an unknown snap keyring 'another-snap-id'",
        );
      });
    });

    describe('#handleGetSelectedAccounts', () => {
      it('gets the selected accounts', async () => {
        mockMessenger.handleRequest.mockResolvedValue(null);
        await keyring.setSelectedAccounts([solDataAccount.id]);
        const result = await keyring.handleKeyringSnapMessage(snapId, {
          method: SnapManageAccountsMethod.GetSelectedAccounts,
        });
        expect(result).toStrictEqual([solDataAccount.id]);
      });

      it('returns an empty array if no accounts are selected', async () => {
        mockMessenger.handleRequest.mockResolvedValue(null);
        const result = await keyring.handleKeyringSnapMessage(snapId, {
          method: SnapManageAccountsMethod.GetSelectedAccounts,
        });
        expect(result).toStrictEqual([]);
      });

      it('ignores an account that does not belong to a snap', async () => {
        mockMessenger.handleRequest.mockResolvedValue(null);
        await keyring.setSelectedAccounts([
          unknownAccount.id,
          ethEoaAccount1.id,
        ]);
        const result = await keyring.handleKeyringSnapMessage(snapId, {
          method: SnapManageAccountsMethod.GetSelectedAccounts,
        });
        expect(result).toStrictEqual([ethEoaAccount1.id]);
      });
    });

    it('fails when the method is invalid', async () => {
      await expect(
        keyring.handleKeyringSnapMessage(snapId, {
          method: 'invalid',
        }),
      ).rejects.toThrow('Method not supported: invalid');
    });
  });

  describe('getAccounts', () => {
    it('returns all account addresses', async () => {
      const addresses = await keyring.getAccounts();
      expect(addresses).toStrictEqual([
        ethEoaAccount1.address.toLowerCase(),
        ethEoaAccount2.address.toLowerCase(),
        ethEoaAccount3.address.toLowerCase(),
        ethErc4337Account.address.toLowerCase(),
        btcAccount.address,
        btcAccountP2pkh.address,
        btcAccountP2sh.address,
        btcAccountP2tr.address,
        solDataAccount.address,
        trxEoaAccount.address,
        xlmAccount.address,
        xrpAccount.address,
        anyGenericAccount.address,
      ]);
    });
  });

  describe('setSelectedAccounts', () => {
    beforeEach(() => {
      mockMessengerHandleRequest({
        [KeyringRpcMethod.SetSelectedAccounts]: () => null,
      });
    });

    it('sets the selected accounts', async () => {
      await keyring.setSelectedAccounts([ethEoaAccount1.id]);
      const result = await keyring.handleKeyringSnapMessage(snapId, {
        method: SnapManageAccountsMethod.GetSelectedAccounts,
      });
      expect(result).toStrictEqual([ethEoaAccount1.id]);
    });

    it('logs an error if the setSelectedAccounts call for a snap fails', async () => {
      const spy = jest.spyOn(console, 'error').mockImplementation();
      mockMessenger.handleRequest.mockImplementation(() => {
        throw new Error('Failed to set selected accounts');
      });
      await keyring.setSelectedAccounts([ethEoaAccount1.id]);
      expect(spy).toHaveBeenCalledWith(
        `Failed to set selected accounts for ${snapId} snap: 'Failed to set selected accounts'`,
      );
    });
  });

  describe('serialize', () => {
    it('returns the keyring state', async () => {
      const expectedState = {
        accounts: {
          [ethEoaAccount1.id]: { account: ethEoaAccount1, snapId },
          [ethEoaAccount2.id]: { account: ethEoaAccount2, snapId },
          [ethEoaAccount3.id]: { account: ethEoaAccount3, snapId },
          [ethErc4337Account.id]: { account: ethErc4337Account, snapId },
          [btcAccount.id]: { account: btcAccount, snapId },
          [btcAccountP2pkh.id]: { account: btcAccountP2pkh, snapId },
          [btcAccountP2sh.id]: { account: btcAccountP2sh, snapId },
          [btcAccountP2tr.id]: { account: btcAccountP2tr, snapId },
          [solDataAccount.id]: { account: solDataAccount, snapId },
          [trxEoaAccount.id]: { account: trxEoaAccount, snapId },
          [xlmAccount.id]: { account: xlmAccount, snapId },
          [xrpAccount.id]: { account: xrpAccount, snapId },
          [anyGenericAccount.id]: { account: anyGenericAccount, snapId },
        },
      };
      const state = await keyring.serialize();
      expect(state).toStrictEqual(expectedState);
    });
  });

  describe('deserialize', () => {
    it('restores the keyring state', async () => {
      // State only contains the first account
      const state = {
        accounts: {
          [ethEoaAccount1.id]: { account: ethEoaAccount1, snapId },
        },
      };
      const expectedAddresses = [ethEoaAccount1.address];
      await keyring.deserialize(state as unknown as KeyringState);
      const addresses = await keyring.getAccounts();
      expect(addresses).toStrictEqual(expectedAddresses);
    });

    it('fails to restore an undefined state', async () => {
      // Reset the keyring so it's empty.
      keyring = new SnapKeyring({
        messenger: mockSnapKeyringMessenger,
        callbacks: mockCallbacks,
      });
      await keyring.deserialize(undefined as unknown as KeyringState);
      expect(await keyring.getAccounts()).toStrictEqual([]);
    });

    it('fails to restore an empty state', async () => {
      // Reset the keyring so it's empty.
      keyring = new SnapKeyring({
        messenger: mockSnapKeyringMessenger,
        callbacks: mockCallbacks,
      });
      await expect(
        keyring.deserialize({} as unknown as KeyringState),
      ).rejects.toThrow('Cannot convert undefined or null to object');
      expect(await keyring.getAccounts()).toStrictEqual([]);
    });

    it('does not clear existing state when a snap fails validation', async () => {
      const otherSnapId = 'local:snap.other' as SnapId;
      await keyring.deserialize({
        accounts: {
          [ethEoaAccount1.id]: { account: ethEoaAccount1, snapId },
        },
      } as unknown as KeyringState);

      await expect(
        keyring.deserialize({
          accounts: {
            [ethEoaAccount1.id]: { account: ethEoaAccount1, snapId },
            [ethEoaAccount2.id]: {
              account: {} as KeyringAccount,
              snapId: otherSnapId,
            },
          },
        } as unknown as KeyringState),
      ).rejects.toThrow(/Expected/u);

      expect(await keyring.getAccounts()).toStrictEqual([
        ethEoaAccount1.address,
      ]);
    });

    it.each([
      ethEoaAccount1,
      ethErc4337Account,
      btcAccount,
      btcAccountP2pkh,
      btcAccountP2sh,
      btcAccountP2tr,
      btcTestnetAccount,
      solDataAccount,
      trxEoaAccount,
      xlmAccount,
      xrpAccount,
    ])('migrates accounts v1: %s', async (expectedAccount: KeyringAccount) => {
      // A v1 account has no scopes, so remove it.
      const state = {
        accounts: {
          [expectedAccount.id]: {
            account: noScopes(expectedAccount),
            snapId,
          },
        },
      };
      await keyring.deserialize(state as unknown as KeyringState);
      const account = keyring.getAccountByAddress(expectedAccount.address);
      expect(account).toBeDefined();
      expect(account?.scopes).toStrictEqual(expectedAccount.scopes);
    });

    it.each([
      ethEoaAccount1,
      ethErc4337Account,
      btcAccount,
      btcTestnetAccount,
      solDataAccount,
      trxEoaAccount,
      xlmAccount,
      xrpAccount,
      anyGenericAccount,
    ])(
      'migrates v2 accounts to v1 accounts is noop: %s',
      (expectedAccount: KeyringAccount) => {
        expect(migrateAccountV1(expectedAccount)).toBe(expectedAccount);
      },
    );

    it('unknown v1 accounts scopes defaults to EOA scopes', () => {
      expect(getScopesForAccountV1(unknownAccount)).toStrictEqual([
        EthScope.Eoa,
      ]);
    });
  });

  describe('async request redirect', () => {
    const isNotAllowedOrigin = async (
      allowedOrigins: string[],
      redirectUrl: string,
    ): Promise<void> => {
      const { origin } = new URL(redirectUrl);
      const snapObject = {
        id: snapId,
        manifest: {
          initialPermissions:
            allowedOrigins.length > 0
              ? { 'endowment:keyring': { allowedOrigins } }
              : {},
        },
        enabled: true,
      };
      mockMessenger.get.mockReturnValue(snapObject);
      mockMessenger.handleRequest.mockResolvedValue({
        pending: true,
        redirect: {
          message: 'Go to dapp to continue.',
          url: redirectUrl,
        },
      });
      const requestPromise = keyring.signPersonalMessage(
        ethEoaAccount1.address,
        'hello',
      );

      await expect(requestPromise).rejects.toThrow(
        `Redirect URL domain '${origin}' is not an allowed origin by snap '${snapId}'`,
      );
    };

    it.each([
      [{ message: 'Go to dapp to continue.' }],
      [{ url: 'https://example.com/sign?tx=1234' }],
      [{ url: 'https://example.com/sign?tx=12345', message: 'Go to dapp.' }],
    ])('returns a redirect %s', async (redirect) => {
      const spy = jest.spyOn(console, 'log').mockImplementation();

      const snapObject = {
        id: snapId,
        manifest: {
          initialPermissions: {
            'endowment:keyring': {
              allowedOrigins: ['https://example.com'],
            },
          },
        },
        enabled: true,
      };
      mockMessenger.get.mockReturnValue(snapObject);

      mockMessenger.handleRequest.mockResolvedValue({
        pending: true,
        redirect,
      });
      const requestPromise = keyring.signPersonalMessage(
        ethEoaAccount1.address,
        'hello',
      );

      const { calls } = mockMessenger.handleRequest.mock;
      const requestId = calls[calls.length - 1][0].request.params.id;
      await keyring.handleKeyringSnapMessage(snapId, {
        method: KeyringEvent.RequestRejected,
        params: { id: requestId },
      });

      const { url = '', message = '' } = redirect as {
        url?: string;
        message?: string;
      };

      // We need to await on the request promise because the request submission
      // is async, so if we don't await, the test will exit before the promise
      // gets resolved.
      await expect(requestPromise).rejects.toThrow(
        'Request rejected by user or snap.',
      );

      // Check that `redirectUser` was called with the correct parameters
      expect(mockCallbacks.redirectUser).toHaveBeenCalledWith(
        snapId,
        url,
        message,
      );
      spy.mockRestore();
    });

    it('throws an error if async request redirect url is not an allowed origin', async () => {
      expect.hasAssertions();
      await isNotAllowedOrigin(
        ['https://allowed.com'],
        'https://notallowed.com/sign?tx=1234',
      );
    });

    it('throws an error if no allowed origins', async () => {
      expect.hasAssertions();
      await isNotAllowedOrigin([], 'https://example.com/sign?tx=1234');
    });

    it('throws an error if the Snap is undefined', async () => {
      const redirect = {
        message: 'Go to dapp to continue.',
        url: 'https://example.com/sign?tx=1234',
      };

      mockMessenger.get.mockReturnValue(undefined);

      mockMessenger.handleRequest.mockResolvedValue({
        pending: true,
        redirect,
      });
      const requestPromise = keyring.signPersonalMessage(
        ethEoaAccount1.address,
        'hello',
      );

      await expect(requestPromise).rejects.toThrow(
        `Snap '${snapId}' not found.`,
      );
    });
  });

  describe('signTransaction', () => {
    it('signs a ethereum transaction synchronously', async () => {
      const mockTx: TypedTxData = {
        data: '0x00',
        gasLimit: '0x26259fe',
        gasPrice: '0x1',
        nonce: '0xfffffffe',
        to: '0xccccccccccccd000000000000000000000000000',
        value: '0x1869e',
        chainId: '0x1',
        type: '0x0',
      };
      const mockSignedTx: TypedTxData = {
        ...mockTx,
        r: '0x0',
        s: '0x0',
        v: '0x25',
      };
      const tx = createTx(mockTx);
      const expectedSignedTx = createTx(mockSignedTx, { common: tx.common });
      const expectedScope = EthScope.Mainnet;

      mockMessenger.handleRequest.mockResolvedValue({
        pending: false,
        result: mockSignedTx,
      });

      const signature = await keyring.signTransaction(
        ethEoaAccount1.address,
        tx,
      );
      expect(mockMessenger.handleRequest).toHaveBeenCalledWith({
        snapId,
        handler: 'onKeyringRequest',
        origin: 'metamask',
        request: {
          id: expect.any(String),
          jsonrpc: '2.0',
          method: 'keyring_submitRequest',
          params: {
            id: expect.any(String),
            scope: expectedScope,
            origin: 'metamask',
            account: ethEoaAccount1.id,
            request: {
              method: 'eth_signTransaction',
              params: [
                {
                  ...mockTx,
                  from: ethEoaAccount1.address,
                },
              ],
            },
          },
        },
      });
      expect(signature).toStrictEqual(expectedSignedTx);
    });

    it('keeps the chain of a non-Mainnet transaction when signing', async () => {
      const common = createCustomCommon(
        { chainId: 11155111, name: 'sepolia' },
        Mainnet,
      );
      const mockTx: TypedTxData = {
        data: '0x00',
        gasLimit: '0x26259fe',
        gasPrice: '0x1',
        nonce: '0xfffffffe',
        to: '0xccccccccccccd000000000000000000000000000',
        value: '0x1869e',
        chainId: '0xaa36a7',
        type: '0x0',
      };
      const mockSignedTx: TypedTxData = {
        ...mockTx,
        r: '0x0',
        s: '0x0',
        v: '0x1546d71',
      };
      const tx = createTx(mockTx, { common });

      mockMessenger.handleRequest.mockResolvedValue({
        pending: false,
        result: mockSignedTx,
      });

      const signedTx = await keyring.signTransaction(
        ethEoaAccount1.address,
        tx,
      );

      expect((signedTx as TypedTransaction).common.chainId()).toBe(
        BigInt(11155111),
      );
      expect((signedTx as TypedTransaction).toJSON()).toStrictEqual(
        createTx(mockSignedTx, { common }).toJSON(),
      );
    });
  });

  describe('signTypedData', () => {
    const dataToSign = {
      types: {
        EIP712Domain: [
          { name: 'name', type: 'string' },
          { name: 'version', type: 'string' },
          { name: 'chainId', type: 'uint256' },
          { name: 'verifyingContract', type: 'address' },
        ],
        Person: [
          { name: 'name', type: 'string' },
          { name: 'wallet', type: 'address' },
        ],
        Mail: [
          { name: 'from', type: 'Person' },
          { name: 'to', type: 'Person' },
          { name: 'contents', type: 'string' },
        ],
      },
      primaryType: 'Mail',
      domain: {
        name: 'Ether Mail',
        version: '1',
        chainId: 1,
        verifyingContract: '0xCcCCccccCCCCcCCCCCCcCcCccCcCCCcCcccccccC',
      },
      message: {
        from: {
          name: 'Cow',
          wallet: '0xCD2a3d9F938E13CD947Ec05AbC7FE734Df8DD826',
        },
        to: {
          name: 'Bob',
          wallet: '0xbBbBBBBbbBBBbbbBbbBbbbbBBbBbbbbBbBbbBBbB',
        },
        contents: 'Hello, Bob!',
      },
    };

    const expectedScope = EthScope.Mainnet;
    const expectedSignature =
      '0x4355c47d63924e8a72e509b65029052eb6c299d53a04e167c5775fd466751c9d07299936d304c153f6443dfa05f40ff007d72911b6f72307f996231605b915621c';

    it('signs typed data without options', async () => {
      mockMessenger.handleRequest.mockResolvedValue({
        pending: false,
        result: expectedSignature,
      });

      const signature = await keyring.signTypedData(
        ethEoaAccount1.address,
        dataToSign,
      );
      expect(mockMessenger.handleRequest).toHaveBeenCalledWith({
        snapId,
        handler: 'onKeyringRequest',
        origin: 'metamask',
        request: {
          id: expect.any(String),
          jsonrpc: '2.0',
          method: 'keyring_submitRequest',
          params: {
            id: expect.any(String),
            scope: expectedScope,
            origin: 'metamask',
            account: ethEoaAccount1.id,
            request: {
              method: 'eth_signTypedData_v1',
              params: [ethEoaAccount1.address, dataToSign],
            },
          },
        },
      });
      expect(signature).toStrictEqual(expectedSignature);
    });

    it('signs typed data options (v4)', async () => {
      mockMessenger.handleRequest.mockResolvedValue({
        pending: false,
        result: expectedSignature,
      });

      const signature = await keyring.signTypedData(
        ethEoaAccount1.address,
        dataToSign,
        { version: SignTypedDataVersion.V4 },
      );
      expect(mockMessenger.handleRequest).toHaveBeenCalledWith({
        snapId,
        handler: 'onKeyringRequest',
        origin: 'metamask',
        request: {
          id: expect.any(String),
          jsonrpc: '2.0',
          method: 'keyring_submitRequest',
          params: {
            id: expect.any(String),
            scope: expectedScope,
            origin: 'metamask',
            account: ethEoaAccount1.id,
            request: {
              method: 'eth_signTypedData_v4',
              params: [ethEoaAccount1.address, dataToSign],
            },
          },
        },
      });
      expect(signature).toStrictEqual(expectedSignature);
    });

    it('signs typed data invalid options (v2)', async () => {
      mockMessenger.handleRequest.mockResolvedValue({
        pending: false,
        result: expectedSignature,
      });

      const signature = await keyring.signTypedData(
        ethEoaAccount1.address,
        dataToSign,
        { version: 'V2' as any },
      );
      expect(mockMessenger.handleRequest).toHaveBeenCalledWith({
        snapId,
        handler: 'onKeyringRequest',
        origin: 'metamask',
        request: {
          id: expect.any(String),
          jsonrpc: '2.0',
          method: 'keyring_submitRequest',
          params: {
            id: expect.any(String),
            scope: expectedScope,
            origin: 'metamask',
            account: ethEoaAccount1.id,
            request: {
              method: 'eth_signTypedData_v1',
              params: [ethEoaAccount1.address, dataToSign],
            },
          },
        },
      });
      expect(signature).toStrictEqual(expectedSignature);
    });

    it('signs typed data without domain chainId has no scope', async () => {
      mockMessenger.handleRequest.mockResolvedValue({
        pending: false,
        result: expectedSignature,
      });

      const dataToSignWithoutDomainChainId = {
        ...dataToSign,
        domain: {
          name: dataToSign.domain.name,
          version: dataToSign.domain.version,
          verifyingContract: dataToSign.domain.verifyingContract,
          // We do not defined the chainId (it's currently marked as
          // optional in the current type declaration).
          // chainId: 1,
        },
      };

      const signature = await keyring.signTypedData(
        ethEoaAccount1.address,
        dataToSignWithoutDomainChainId,
        { version: SignTypedDataVersion.V4 },
      );
      expect(mockMessenger.handleRequest).toHaveBeenCalledWith({
        snapId,
        handler: 'onKeyringRequest',
        origin: 'metamask',
        request: {
          id: expect.any(String),
          jsonrpc: '2.0',
          method: 'keyring_submitRequest',
          params: {
            id: expect.any(String),
            // Without chainId alongside the typed message, we cannot
            // compute the scope for this request!
            scope: '', // Default value for `signTypedTransaction`
            origin: 'metamask',
            account: ethEoaAccount1.id,
            request: {
              method: 'eth_signTypedData_v4',
              params: [ethEoaAccount1.address, dataToSignWithoutDomainChainId],
            },
          },
        },
      });
      expect(signature).toStrictEqual(expectedSignature);
    });

    it('calls eth_prepareUserOperation', async () => {
      const baseTxs = [
        {
          to: '0x0c54fccd2e384b4bb6f2e405bf5cbc15a017aafb' as Hex,
          value: '0x0',
          data: '0x',
        },
        {
          to: '0x660265edc169bab511a40c0e049cc1e33774443d' as Hex,
          value: '0x0',
          data: '0x619a309f',
        },
      ];

      const expectedBaseUserOp = {
        callData: '0x70641a22000000000000000000000000f3de3c0d654fda23da',
        initCode: '0x',
        nonce: '0x1',
        gasLimits: {
          callGasLimit: '0x58a83',
          verificationGasLimit: '0xe8c4',
          preVerificationGas: '0xc57c',
        },
        dummySignature: '0x',
        dummyPaymasterAndData: '0x',
        bundlerUrl: 'https://bundler.example.com/rpc',
      };

      mockMessenger.handleRequest.mockReturnValueOnce({
        pending: false,
        result: expectedBaseUserOp,
      });

      const baseUserOp = await keyring.prepareUserOperation(
        ethErc4337Account.address,
        baseTxs,
        executionContext,
      );

      expect(mockMessenger.handleRequest).toHaveBeenCalledWith({
        snapId,
        handler: 'onKeyringRequest',
        origin: 'metamask',
        request: {
          id: expect.any(String),
          jsonrpc: '2.0',
          method: 'keyring_submitRequest',
          params: {
            id: expect.any(String),
            scope: toCaipChainId(
              KnownCaipNamespace.Eip155,
              executionContext.chainId,
            ),
            origin: 'metamask',
            account: ethErc4337Account.id,
            request: {
              method: 'eth_prepareUserOperation',
              params: baseTxs,
            },
          },
        },
      });

      expect(baseUserOp).toStrictEqual(expectedBaseUserOp);
    });

    it('calls eth_patchUserOperation', async () => {
      const userOp = {
        sender: ethErc4337Account.address,
        nonce: '0x1',
        initCode: '0x',
        callData: '0x1234',
        callGasLimit: '0x58a83',
        verificationGasLimit: '0xe8c4',
        preVerificationGas: '0xc57c',
        maxFeePerGas: '0x87f0878c0',
        maxPriorityFeePerGas: '0x1dcd6500',
        paymasterAndData: '0x',
        signature: '0x',
      };

      const expectedPatch = {
        paymasterAndData: '0x1234',
      };

      mockMessenger.handleRequest.mockReturnValueOnce({
        pending: false,
        result: expectedPatch,
      });

      const patch = await keyring.patchUserOperation(
        ethErc4337Account.address,
        userOp,
        executionContext,
      );

      expect(mockMessenger.handleRequest).toHaveBeenCalledWith({
        snapId,
        handler: 'onKeyringRequest',
        origin: 'metamask',
        request: {
          id: expect.any(String),
          jsonrpc: '2.0',
          method: 'keyring_submitRequest',
          params: {
            id: expect.any(String),
            scope: toCaipChainId(
              KnownCaipNamespace.Eip155,
              executionContext.chainId,
            ),
            origin: 'metamask',
            account: ethErc4337Account.id,
            request: {
              method: 'eth_patchUserOperation',
              params: [userOp],
            },
          },
        },
      });

      expect(patch).toStrictEqual(expectedPatch);
    });

    it('calls eth_signUserOperation', async () => {
      const userOp = {
        sender: ethErc4337Account.address,
        nonce: '0x1',
        initCode: '0x',
        callData: '0x1234',
        callGasLimit: '0x58a83',
        verificationGasLimit: '0xe8c4',
        preVerificationGas: '0xc57c',
        maxFeePerGas: '0x87f0878c0',
        maxPriorityFeePerGas: '0x1dcd6500',
        paymasterAndData: '0x',
        signature: '0x',
      };

      mockMessenger.handleRequest.mockReturnValueOnce({
        pending: false,
        result: expectedSignature,
      });

      const signature = await keyring.signUserOperation(
        ethErc4337Account.address,
        userOp,
        executionContext,
      );

      expect(mockMessenger.handleRequest).toHaveBeenCalledWith({
        snapId,
        handler: 'onKeyringRequest',
        origin: 'metamask',
        request: {
          id: expect.any(String),
          jsonrpc: '2.0',
          method: 'keyring_submitRequest',
          params: {
            id: expect.any(String),
            scope: toCaipChainId(
              KnownCaipNamespace.Eip155,
              executionContext.chainId,
            ),
            origin: 'metamask',
            account: ethErc4337Account.id,
            request: {
              method: 'eth_signUserOperation',
              params: [userOp],
            },
          },
        },
      });

      expect(signature).toStrictEqual(expectedSignature);
    });
  });

  describe('signPersonalMessage', () => {
    it('signs a personal message', async () => {
      const mockMessage = 'Hello World!';
      const expectedSignature = '0x0';
      mockMessenger.handleRequest.mockResolvedValue({
        pending: false,
        result: expectedSignature,
      });
      const signature = await keyring.signPersonalMessage(
        ethEoaAccount1.address,
        mockMessage,
      );
      expect(signature).toStrictEqual(expectedSignature);
    });

    it('fails if the address is not found', async () => {
      const mockMessage = 'Hello World!';
      await expect(
        keyring.signPersonalMessage('0x0', mockMessage),
      ).rejects.toThrow("Account '0x0' not found");
    });
  });

  describe('signMessage', () => {
    it('signs a message', async () => {
      const mockMessage =
        '0x1c8aff950685c2ed4bc3174f3472287b56d9517b9c948127319a09a7a36deac8';
      const expectedSignature = '0x0';
      mockMessenger.handleRequest.mockResolvedValue({
        pending: false,
        result: expectedSignature,
      });
      const signature = await keyring.signMessage(
        ethEoaAccount1.address,
        mockMessage,
      );
      expect(signature).toStrictEqual(expectedSignature);
      expect(mockMessenger.handleRequest).toHaveBeenCalledWith({
        handler: 'onKeyringRequest',
        origin: 'metamask',
        request: {
          id: expect.any(String),
          jsonrpc: '2.0',
          method: 'keyring_submitRequest',
          params: {
            id: expect.any(String),
            scope: expect.any(String),
            origin: 'metamask',
            account: ethEoaAccount1.id,
            request: {
              method: 'eth_sign',
              params: [ethEoaAccount1.address, mockMessage],
            },
          },
        },
        snapId: 'local:snap.mock',
      });
    });
  });

  describe('exportAccount', () => {
    it('fails to export an account', async () => {
      expect(() => keyring.exportAccount(ethEoaAccount1.address)).toThrow(
        'Exporting accounts from snaps is not supported',
      );
    });
  });

  describe('removeAccount', () => {
    it('throws an error if the account is not found', async () => {
      await expect(keyring.removeAccount('0x0')).rejects.toThrow(
        "Account '0x0' not found",
      );
    });

    it('removes an account', async () => {
      mockMessenger.handleRequest.mockResolvedValue(null);
      await keyring.removeAccount(ethEoaAccount1.address);
      expect(await keyring.getAccounts()).toStrictEqual([
        accounts[1].address,
        accounts[2].address,
        accounts[3].address,
        accounts[4].address,
        accounts[5].address,
        accounts[6].address,
        accounts[7].address,
        accounts[8].address,
        accounts[9].address,
        accounts[10].address,
        accounts[11].address,
        accounts[12].address,
      ]);
    });

    it('drops the per-snap wrapper when the last account for that Snap is removed', async () => {
      const isolatedKeyring = new SnapKeyring({
        messenger: mockSnapKeyringMessenger,
        callbacks: mockCallbacks,
        isAnyAccountTypeAllowed: true,
      });
      await isolatedKeyring.deserialize({
        accounts: {
          [ethEoaAccount1.id]: {
            account: ethEoaAccount1 as unknown as KeyringAccount,
            snapId,
          },
        },
      } as unknown as KeyringState);
      mockMessenger.handleRequest.mockResolvedValue(null);
      await isolatedKeyring.removeAccount(ethEoaAccount1.address);
      expect(await isolatedKeyring.getAccounts()).toStrictEqual([]);
    });

    it('rejects pending requests when the last account is removed', async () => {
      const isolatedKeyring = new SnapKeyring({
        messenger: mockSnapKeyringMessenger,
        callbacks: mockCallbacks,
        isAnyAccountTypeAllowed: true,
      });
      await isolatedKeyring.deserialize({
        accounts: {
          [ethEoaAccount1.id]: {
            account: ethEoaAccount1 as unknown as KeyringAccount,
            snapId,
          },
        },
      } as unknown as KeyringState);

      // Start an async signing request that won't complete without explicit approval.
      mockMessenger.handleRequest.mockResolvedValue({ pending: true });
      const pendingRequest = isolatedKeyring.signPersonalMessage(
        ethEoaAccount1.address,
        'hello',
      );

      // Removing the last account triggers #removeSnapKeyringIfEmpty -> destroy(),
      // which rejects all pending requests.
      mockMessenger.handleRequest.mockResolvedValue(null);
      await isolatedKeyring.removeAccount(ethEoaAccount1.address);

      await expect(pendingRequest).rejects.toThrow(
        `Keyring for snap '${snapId}' has been destroyed`,
      );
    });

    it('removes the account and warn if Snap fails', async () => {
      const spy = jest.spyOn(console, 'error').mockImplementation();
      mockMessenger.handleRequest.mockRejectedValue('some error');
      await keyring.removeAccount(ethEoaAccount1.address);
      expect(await keyring.getAccounts()).toStrictEqual([
        accounts[1].address,
        accounts[2].address,
        accounts[3].address,
        accounts[4].address,
        accounts[5].address,
        accounts[6].address,
        accounts[7].address,
        accounts[8].address,
        accounts[9].address,
        accounts[10].address,
        accounts[11].address,
        accounts[12].address,
      ]);
      expect(console.error).toHaveBeenCalledWith(
        `Account '${ethEoaAccount1.id}' may not have been removed from snap '${snapId}':`,
        'some error',
      );

      spy.mockRestore();
    });
  });

  describe('listAccounts', () => {
    it('returns the list of accounts', async () => {
      const snapMetadata = {
        id: snapId,
      };
      const snapObject = {
        id: snapId,
        manifest: {
          proposedName: 'Snap Name',
        },
        enabled: true,
      };
      mockMessenger.get.mockReturnValue(snapObject);
      const result = keyring.listAccounts();
      const expected = accounts.map((a) => ({
        ...a,
        metadata: {
          name: '',
          importTime: 0,
          snap: snapMetadata,
          keyring: {
            type: 'Snap Keyring',
          },
        },
      }));
      expect(result).toStrictEqual(expected);
    });
  });

  describe('getAccountsBySnapId', () => {
    it('returns the list of addresses of a Snap', async () => {
      const addresses = await keyring.getAccountsBySnapId(snapId);
      expect(addresses).toStrictEqual(accounts.map((a) => a.address));
    });

    it('returns an empty array for an unknown Snap', async () => {
      const addresses = await keyring.getAccountsBySnapId(
        'unknown-snap' as SnapId,
      );
      expect(addresses).toStrictEqual([]);
    });
  });

  describe('getAccountByAddress', () => {
    it('returns the account with that address', async () => {
      const snapMetadata = {
        manifest: {
          proposedName: 'snap-name',
        },
        id: snapId,
        enabled: true,
      };
      mockMessenger.get.mockReturnValue(snapMetadata);
      expect(keyring.getAccountByAddress(ethEoaAccount1.address)).toStrictEqual(
        {
          ...ethEoaAccount1,
          metadata: {
            name: '',
            importTime: 0,
            snap: { id: snapId },
            keyring: { type: 'Snap Keyring' },
          },
        },
      );
    });

    it('returns undefined when account is not found', () => {
      const nonExistentAddress = '0x0000000000000000000000000000000000000000';
      expect(keyring.getAccountByAddress(nonExistentAddress)).toBeUndefined();
    });
  });

  describe('createAccount', () => {
    const account = newEthEoaAccount;

    const options = {
      some: 'options',
      valid: true,
    };

    it('creates an account', async () => {
      mockMessengerHandleRequest({
        [KeyringRpcMethod.CreateAccount]: async () => {
          // When calling `keyring_createAccount`, we expect the Snap to
          // emit a `notify:accountCreated`.
          await keyring.handleKeyringSnapMessage(snapId, {
            method: KeyringEvent.AccountCreated,
            params: {
              account: account as unknown as KeyringAccount,
            },
          });

          return account;
        },
      });

      await keyring.createAccount(snapId, options);

      expect(mockMessenger.handleRequest).toHaveBeenLastCalledWith(
        mockKeyringRpcRequest(KeyringRpcMethod.CreateAccount, {
          options,
        }),
      );
      expect(mockCallbacks.addAccount).toHaveBeenLastCalledWith(
        account.address.toLowerCase(),
        snapId,
        expect.any(Function),
        expect.any(Promise),
        undefined,
        // Since no internal options have been given to `keyring.createAccount`, the default internal
        // options will be used automatically!
        getDefaultInternalOptions(),
      );
    });

    it('creates an account with some internal options', async () => {
      // We will extract it from the internal options when calling `keyring_createAccount`.
      let correlationId: string = '';

      mockMessengerHandleRequest({
        [KeyringRpcMethod.CreateAccount]: async (request) => {
          assert(request, CreateAccountRequestStruct);

          // When using `createAccount` through the Snap keyring, some internal options context
          // will be injected into the params (with the `metamask` key), so we expect to have
          // them to be defined.
          const params = request.params.options as MetaMaskOptions;
          expect(params.metamask).toBeDefined();
          expect(params.metamask?.correlationId).toBeDefined();

          // We know it's well-defined from here.
          correlationId = params.metamask?.correlationId as string;

          await keyring.handleKeyringSnapMessage(snapId, {
            method: KeyringEvent.AccountCreated,
            params: {
              account: account as unknown as KeyringAccount,
              // We need to forward this internal context back to the Snap keyring
              // to be able to map the internal options.
              // NOTE: It's safe to use type cast, since we have already checked that
              // params.metamask is defined!
              metamask: params.metamask as MetaMaskOptions,
            },
          });

          return account;
        },
      });

      // Skip everything!
      const internalOptions: SnapKeyringInternalOptions = {
        displayConfirmation: false,
        displayAccountNameSuggestion: false,
        setSelectedAccount: false,
      };

      await keyring.createAccount(snapId, options, internalOptions);

      expect(mockMessenger.handleRequest).toHaveBeenLastCalledWith(
        mockKeyringRpcRequest(KeyringRpcMethod.CreateAccount, {
          options: {
            ...options,
            // Internal options context being injected by the Snap keyring.
            ...({
              metamask: {
                correlationId,
              },
            } as MetaMaskOptions),
          },
        }),
      );
      expect(mockCallbacks.addAccount).toHaveBeenLastCalledWith(
        account.address.toLowerCase(),
        snapId,
        expect.any(Function),
        expect.any(Promise),
        undefined,
        // They must be matching the one we initially sent.
        internalOptions,
      );
    });

    it('fallbacks to the default internal options if the correlationId is incorrect', async () => {
      const consoleSpy = jest.spyOn(console, 'warn').mockImplementation();
      const unknownCorrelationId = uuid();

      mockMessengerHandleRequest({
        [KeyringRpcMethod.CreateAccount]: async (request) => {
          assert(request, CreateAccountRequestStruct);

          await keyring.handleKeyringSnapMessage(snapId, {
            method: KeyringEvent.AccountCreated,
            params: {
              account: account as unknown as KeyringAccount,
              // If we don't forward the correct correlation ID, then we'll fallback to the
              // default internal options values.
              metamask: {
                correlationId: unknownCorrelationId,
              } as MetaMaskOptions,
            },
          });

          return account;
        },
      });

      // Skip everything!
      const internalOptions: SnapKeyringInternalOptions = {
        displayConfirmation: false,
        displayAccountNameSuggestion: false,
      };

      await keyring.createAccount(snapId, options, internalOptions);

      expect(mockMessenger.handleRequest).toHaveBeenLastCalledWith(
        mockKeyringRpcRequest(KeyringRpcMethod.CreateAccount, {
          options: {
            ...options,
            // Internal options context being injected by the Snap keyring.
            ...({
              metamask: {
                correlationId: expect.any(String),
              },
            } as MetaMaskOptions),
          },
        }),
      );
      expect(mockCallbacks.addAccount).toHaveBeenLastCalledWith(
        account.address.toLowerCase(),
        snapId,
        expect.any(Function),
        expect.any(Promise),
        undefined,
        // Since the Snap tried to use an unknown correlation ID, we will log
        // something and fallback to the default ones.
        getDefaultInternalOptions(),
      );

      expect(consoleSpy).toHaveBeenCalledWith(
        `SnapKeyring - Received unmapped correlation ID: "${unknownCorrelationId}"`,
      );
    });

    it('cannot use reserved options field', async () => {
      const reserved = 'metamask';

      await expect(
        keyring.createAccount(snapId, {
          ...options,
          [reserved]: {
            thisOne: 'is reserved by us',
          },
        }),
      ).rejects.toThrow(
        `The '${reserved}' property is reserved for internal use`,
      );
    });
  });

  describe('createAccounts', () => {
    const newAccount1 = {
      ...newEthEoaAccount,
      id: 'aa11bb22-cc33-4d44-8e55-ff6677889900',
      address: '0xaabbccddee00112233445566778899aabbccddee',
    };
    const newAccount2 = {
      ...newEthEoaAccount,
      id: 'bb11bb22-cc33-4d44-9e55-ff6677889900',
      address: '0xbbccddee00112233445566778899aabbccddeeff',
    };
    const newAccount3 = {
      ...newEthEoaAccount,
      id: 'cc11bb22-cc33-4d44-ae55-ff6677889900',
      address: '0xccddee00112233445566778899aabbccddee0011',
    };

    const entropySource = '01JQCAKR17JARQXZ0NDP760N1K';

    const snapMetadata = {
      manifest: {
        proposedName: 'snap-name',
      },
      id: snapId,
      enabled: true,
    };

    it('creates multiple accounts', async () => {
      mockCallbacks.addAccount.mockClear();
      mockCallbacks.saveState.mockClear();

      mockMessenger.get.mockReturnValue(snapMetadata);

      const accountsToCreate = [newAccount1, newAccount2, newAccount3];

      mockMessengerHandleRequest({
        [KeyringRpcMethod.CreateAccounts]: async () => {
          // Unlike createAccount, createAccounts does NOT emit AccountCreated events
          // for each account. It returns all accounts directly.
          return accountsToCreate;
        },
      });

      const options: CreateAccountOptions = {
        type: AccountCreationType.Bip44DeriveIndexRange,
        entropySource,
        range: {
          from: 0,
          to: 2,
        },
      };
      const result = await keyring.createAccounts(snapId, options);

      expect(mockMessenger.handleRequest).toHaveBeenLastCalledWith(
        mockKeyringRpcRequest(KeyringRpcMethod.CreateAccounts, { options }),
      );

      // Verify all accounts were returned
      expect(result).toStrictEqual(accountsToCreate);

      // Verify all accounts were added to the internal state
      for (const account of accountsToCreate) {
        expect(keyring.getAccountByAddress(account.address)).toMatchObject({
          ...account,
          metadata: expect.objectContaining({
            snap: expect.objectContaining({
              id: snapId,
            }),
          }),
        });
      }

      // IMPORTANT: Unlike createAccount, createAccounts does NOT call saveState callback
      // because we expect this to be called within a `withKeyringV2` transaction (which
      // handles the persistence of the keyring state).
      expect(mockCallbacks.saveState).not.toHaveBeenCalled();

      // IMPORTANT: Unlike createAccount, createAccounts does NOT call addAccount callback
      // because accounts are created in batch
      expect(mockCallbacks.addAccount).not.toHaveBeenCalled();
    });

    it('creates a single account through createAccounts', async () => {
      mockCallbacks.addAccount.mockClear();
      mockCallbacks.saveState.mockClear();

      mockMessenger.get.mockReturnValue(snapMetadata);

      const accountToCreate = [newAccount1];

      mockMessengerHandleRequest({
        [KeyringRpcMethod.CreateAccounts]: async () => accountToCreate,
      });

      const options: CreateAccountOptions = {
        type: AccountCreationType.Bip44DeriveIndex,
        groupIndex: 0,
        entropySource,
      };
      const result = await keyring.createAccounts(snapId, options);

      expect(mockMessenger.handleRequest).toHaveBeenLastCalledWith(
        mockKeyringRpcRequest(KeyringRpcMethod.CreateAccounts, { options }),
      );

      expect(result).toStrictEqual(accountToCreate);
      expect(result).toHaveLength(1);

      // Verify the account was added to the internal state
      expect(keyring.getAccountByAddress(newAccount1.address)).toMatchObject({
        ...newAccount1,
        metadata: expect.objectContaining({
          snap: expect.objectContaining({
            id: snapId,
          }),
        }),
      });

      expect(mockCallbacks.saveState).not.toHaveBeenCalled();
      expect(mockCallbacks.addAccount).not.toHaveBeenCalled();
    });

    it('creates accounts with custom options', async () => {
      mockCallbacks.addAccount.mockClear();
      mockCallbacks.saveState.mockClear();

      const accountsToCreate = [newAccount1, newAccount2];
      const options: CreateAccountOptions = {
        type: AccountCreationType.Custom,
      };

      mockMessengerHandleRequest({
        [KeyringRpcMethod.CreateAccounts]: async () => accountsToCreate,
      });

      const result = await keyring.createAccounts(snapId, options);

      expect(mockMessenger.handleRequest).toHaveBeenLastCalledWith(
        mockKeyringRpcRequest(KeyringRpcMethod.CreateAccounts, { options }),
      );

      expect(result).toStrictEqual(accountsToCreate);
      expect(mockCallbacks.saveState).not.toHaveBeenCalled();
      expect(mockCallbacks.addAccount).not.toHaveBeenCalled();
    });

    it('handles empty response from Snap', async () => {
      mockCallbacks.addAccount.mockClear();
      mockCallbacks.saveState.mockClear();

      mockMessengerHandleRequest({
        [KeyringRpcMethod.CreateAccounts]: async () => [],
      });

      const options: CreateAccountOptions = {
        type: AccountCreationType.Bip44DeriveIndex,
        entropySource,
        groupIndex: 0,
      };
      const result = await keyring.createAccounts(snapId, options);

      expect(result).toStrictEqual([]);
      expect(mockCallbacks.saveState).not.toHaveBeenCalled();
      expect(mockCallbacks.addAccount).not.toHaveBeenCalled();
    });

    it('handles errors from Snap', async () => {
      mockCallbacks.addAccount.mockClear();
      mockCallbacks.saveState.mockClear();

      const errorMessage = 'Failed to create accounts';

      mockMessengerHandleRequest({
        [KeyringRpcMethod.CreateAccounts]: async () => {
          throw new Error(errorMessage);
        },
      });

      const options: CreateAccountOptions = {
        type: AccountCreationType.Bip44DeriveIndex,
        entropySource,
        groupIndex: 0,
      };
      await expect(keyring.createAccounts(snapId, options)).rejects.toThrow(
        errorMessage,
      );

      expect(mockCallbacks.addAccount).not.toHaveBeenCalled();
      expect(mockCallbacks.saveState).not.toHaveBeenCalled();
    });

    it('adds all accounts to the internal map with correct snapId', async () => {
      mockCallbacks.addAccount.mockClear();
      mockCallbacks.saveState.mockClear();

      mockMessenger.get.mockReturnValue(snapMetadata);

      const accountsToCreate = [newAccount1, newAccount2];

      mockMessengerHandleRequest({
        [KeyringRpcMethod.CreateAccounts]: async () => accountsToCreate,
      });

      const options: CreateAccountOptions = {
        type: AccountCreationType.Bip44DeriveIndex,
        entropySource,
        groupIndex: 0,
      };
      await keyring.createAccounts(snapId, options);

      // Verify each account is mapped to the correct snapId
      for (const account of accountsToCreate) {
        const createdAccount = keyring.getAccountByAddress(account.address);
        expect(createdAccount).toBeDefined();
        expect(createdAccount?.metadata.snap?.id).toBe(snapId);
      }

      // saveState is not called by createAccounts (persistence is handled by the caller)
      expect(mockCallbacks.saveState).not.toHaveBeenCalled();
    });

    it('throws error and rolls back Snap state when encountering unsupported accounts', async () => {
      mockCallbacks.addAccount.mockClear();
      mockCallbacks.saveState.mockClear();

      // Create a keyring with isAnyAccountTypeAllowed = false
      const restrictedKeyring = new SnapKeyring({
        messenger: mockSnapKeyringMessenger,
        callbacks: mockCallbacks,
        isAnyAccountTypeAllowed: false,
      });

      const supportedAccount = {
        ...newAccount1,
        id: 'aa11bb22-cc33-4d44-8e55-ff6677889900',
        address: '0xaabbccddee00112233445566778899aabbccddee',
        type: EthAccountType.Eoa,
      };

      const genericAccount = {
        ...newAccount2,
        id: 'bb11bb22-cc33-4d44-9e55-ff6677889900',
        address: '0xbbccddee00112233445566778899aabbccddeeff',
        type: AnyAccountType.Account,
      };

      mockMessengerHandleRequest({
        [KeyringRpcMethod.CreateAccounts]: async () => [
          supportedAccount,
          genericAccount,
        ],
        [KeyringRpcMethod.DeleteAccount]: async () => null,
      });

      const options: CreateAccountOptions = {
        type: AccountCreationType.Bip44DeriveIndex,
        entropySource,
        groupIndex: 0,
      };

      // Should throw error when encountering unsupported account
      await expect(
        restrictedKeyring.createAccounts(snapId, options),
      ).rejects.toThrow(`Cannot create generic account '${genericAccount.id}'`);

      // We still have sent a Snap request to create accounts
      expect(mockMessenger.handleRequest).toHaveBeenNthCalledWith(
        1,
        mockKeyringRpcRequest(KeyringRpcMethod.CreateAccounts, { options }),
      );

      // BUT, we should roll back Snap state by deleting the accounts that were created
      // since generic accounts are not allowed in this keyring configuration
      expect(mockMessenger.handleRequest).toHaveBeenNthCalledWith(
        2,
        mockKeyringRpcRequest(KeyringRpcMethod.DeleteAccount, {
          id: supportedAccount.id,
        }),
      );
      expect(mockMessenger.handleRequest).toHaveBeenNthCalledWith(
        3,
        mockKeyringRpcRequest(KeyringRpcMethod.DeleteAccount, {
          id: genericAccount.id,
        }),
      );

      // No accounts should be added to the keyring state
      expect(
        restrictedKeyring.getAccountByAddress(supportedAccount.address),
      ).toBeUndefined();
      expect(
        restrictedKeyring.getAccountByAddress(genericAccount.address),
      ).toBeUndefined();
    });

    it('handles idempotent account creation by skipping existing accounts', async () => {
      mockCallbacks.addAccount.mockClear();
      mockCallbacks.saveState.mockClear();

      mockMessenger.get.mockReturnValue(snapMetadata);

      const accountsToCreate = [newAccount1, newAccount2];

      // First call: create accounts
      mockMessengerHandleRequest({
        [KeyringRpcMethod.CreateAccounts]: async () => accountsToCreate,
      });

      const options: CreateAccountOptions = {
        type: AccountCreationType.Bip44DeriveIndex,
        entropySource,
        groupIndex: 0,
      };

      const firstResult = await keyring.createAccounts(snapId, options);

      // Verify accounts were created
      expect(firstResult).toHaveLength(2);

      // Clear mocks for second call
      mockCallbacks.addressExists.mockClear();

      // Second call: same accounts should be skipped (idempotent)
      mockMessengerHandleRequest({
        [KeyringRpcMethod.CreateAccounts]: async () => accountsToCreate,
      });

      const secondResult = await keyring.createAccounts(snapId, options);

      // Should return the same accounts (idempotent behavior)
      expect(secondResult).toHaveLength(2);
      expect(secondResult).toStrictEqual(accountsToCreate);

      // addressExists is only called when validating *new* accounts; if it was
      // never called the second time, the accounts were recognised as existing and
      // the add path was skipped entirely.
      expect(mockCallbacks.addressExists).not.toHaveBeenCalled();

      // Verify the original accounts still exist and weren't duplicated
      for (const account of accountsToCreate) {
        const existingAccount = keyring.getAccountByAddress(account.address);
        expect(existingAccount).toBeDefined();
        expect(existingAccount?.id).toBe(account.id);
      }

      // saveState is not called by createAccounts (persistence is handled by the caller)
      expect(mockCallbacks.saveState).not.toHaveBeenCalled();
    });

    it('throws non-AccountError exceptions during account validation', async () => {
      mockCallbacks.addAccount.mockClear();
      mockCallbacks.saveState.mockClear();

      const accountToCreate = [newAccount1];

      mockMessengerHandleRequest({
        [KeyringRpcMethod.DeleteAccount]: async () => null,
        [KeyringRpcMethod.CreateAccounts]: async () => accountToCreate,
      });

      // Mock addressExists to throw a non-AccountError
      const error = 'KeyringController is locked';
      mockCallbacks.addressExists.mockRejectedValue(new Error(error));

      const options: CreateAccountOptions = {
        type: AccountCreationType.Bip44DeriveIndex,
        entropySource,
        groupIndex: 0,
      };

      // Should propagate non-AccountError exceptions
      await expect(keyring.createAccounts(snapId, options)).rejects.toThrow(
        error,
      );
    });

    it('throws error and rolls back when batch contains duplicate addresses', async () => {
      mockCallbacks.addAccount.mockClear();
      mockCallbacks.saveState.mockClear();
      mockCallbacks.addressExists.mockClear();

      mockMessenger.get.mockReturnValue(snapMetadata);

      // Create accounts where two accounts have the same address
      const account1 = {
        ...newAccount1,
        address: '0xddee001122334455667788990abbccddee334455',
      };

      const account2 = {
        ...newAccount2,
        // Same address as account1 (duplicate)
        address: '0xddee001122334455667788990abbccddee334455',
      };

      const account3 = {
        ...newAccount3,
        id: 'ff11bb22-cc33-4d44-be55-ff6677889955',
        address: '0xffee001122334455667788990abbccddee556677',
      };

      const accountsWithDuplicates = [account1, account2, account3];

      mockMessengerHandleRequest({
        [KeyringRpcMethod.CreateAccounts]: async () => accountsWithDuplicates,
        [KeyringRpcMethod.DeleteAccount]: async () => null,
      });

      mockCallbacks.addressExists.mockResolvedValue(false);

      const options: CreateAccountOptions = {
        type: AccountCreationType.Bip44DeriveIndex,
        entropySource,
        groupIndex: 0,
      };

      // Should throw error when encountering duplicate address in batch
      await expect(keyring.createAccounts(snapId, options)).rejects.toThrow(
        `Account '${account2.id}' is already part of this batch (same address or account ID)`,
      );

      // Verify that createAccounts was called on the Snap
      expect(mockMessenger.handleRequest).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          request: expect.objectContaining({
            method: KeyringRpcMethod.CreateAccounts,
          }),
        }),
      );

      // Verify that ALL accounts in the batch were rolled back (deleted from Snap)
      // since the operation failed
      expect(mockMessenger.handleRequest).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          request: expect.objectContaining({
            method: KeyringRpcMethod.DeleteAccount,
            params: { id: account1.id },
          }),
        }),
      );

      expect(mockMessenger.handleRequest).toHaveBeenNthCalledWith(
        3,
        expect.objectContaining({
          request: expect.objectContaining({
            method: KeyringRpcMethod.DeleteAccount,
            params: { id: account2.id },
          }),
        }),
      );

      expect(mockMessenger.handleRequest).toHaveBeenNthCalledWith(
        4,
        expect.objectContaining({
          request: expect.objectContaining({
            method: KeyringRpcMethod.DeleteAccount,
            params: { id: account3.id },
          }),
        }),
      );

      // Should have 4 calls: 1 createAccounts + 3 deleteAccount
      expect(mockMessenger.handleRequest).toHaveBeenCalledTimes(4);

      // Verify that no accounts were added to the keyring
      expect(keyring.getAccountByAddress(account1.address)).toBeUndefined();
      expect(keyring.getAccountByAddress(account3.address)).toBeUndefined();

      // saveState is not called by createAccounts (persistence is handled by the caller)
      expect(mockCallbacks.saveState).not.toHaveBeenCalled();
    });

    it('serializes concurrent createAccounts calls using a lock', async () => {
      mockCallbacks.addAccount.mockClear();
      mockCallbacks.saveState.mockClear();
      mockCallbacks.addressExists.mockClear();

      mockMessenger.get.mockReturnValue(snapMetadata);
      mockCallbacks.addressExists.mockResolvedValue(false);

      // Track the execution order to verify serial execution
      const executionOrder: string[] = [];
      let activeExecutions = 0;
      let maxConcurrentExecutions = 0;

      // Create different accounts for each concurrent call
      const batch1Accounts: KeyringAccount[] = [
        {
          ...newAccount1,
          id: 'a0000000-0000-4000-a000-000000000001',
          address: '0xa000000000000000000000000000000000000001',
        },
      ];

      const batch2Accounts: KeyringAccount[] = [
        {
          ...newAccount1,
          id: 'b0000000-0000-4000-a000-000000000002',
          address: '0xb000000000000000000000000000000000000002',
        },
      ];

      const batch3Accounts: KeyringAccount[] = [
        {
          ...newAccount1,
          id: 'c0000000-0000-4000-a000-000000000003',
          address: '0xc000000000000000000000000000000000000003',
        },
      ];

      // Mock the Snap's createAccounts to track execution and add artificial delay
      const mockConcurrentCreateAccounts = (
        batchNumber: number,
        batchAccounts: KeyringAccount[],
      ): (() => Promise<KeyringAccount[]>) => {
        return async () => {
          // Determine which batch based on the call order
          const batchId = `batch${batchNumber + 1}`;

          // Track when this execution starts
          executionOrder.push(`${batchId}-start`);
          activeExecutions += 1;

          // Track max concurrent executions to verify that they are sequential (should never be >1)
          maxConcurrentExecutions = Math.max(
            maxConcurrentExecutions,
            activeExecutions,
          );

          // Add a delay to simulate async work and increase chance of detecting concurrency issues
          await new Promise((resolve) => setTimeout(resolve, 50));

          // Track when this execution ends
          activeExecutions -= 1;
          executionOrder.push(`${batchId}-end`);

          // Return the appropriate batch based on call order
          return batchAccounts;
        };
      };
      mockMessengerHandleRequest({
        [KeyringRpcMethod.CreateAccounts]: jest
          .fn()
          .mockImplementationOnce(
            mockConcurrentCreateAccounts(0, batch1Accounts),
          )
          .mockImplementationOnce(
            mockConcurrentCreateAccounts(1, batch2Accounts),
          )
          .mockImplementationOnce(
            mockConcurrentCreateAccounts(2, batch3Accounts),
          ),
      });

      const options: CreateAccountOptions = {
        type: AccountCreationType.Bip44DeriveIndex,
        entropySource,
        groupIndex: 0,
      };

      // Launch 3 concurrent createAccounts calls
      const [result1, result2, result3] = await Promise.all([
        keyring.createAccounts(snapId, options),
        keyring.createAccounts(snapId, options),
        keyring.createAccounts(snapId, options),
      ]);

      // Verify that all calls completed successfully
      expect(result1).toStrictEqual(batch1Accounts);
      expect(result2).toStrictEqual(batch2Accounts);
      expect(result3).toStrictEqual(batch3Accounts);

      // Verify that operations were serialized (never more than 1 active at a time)
      expect(maxConcurrentExecutions).toBe(1);

      // Verify the execution order: each batch must complete before the next starts
      expect(executionOrder).toStrictEqual([
        'batch1-start',
        'batch1-end',
        'batch2-start',
        'batch2-end',
        'batch3-start',
        'batch3-end',
      ]);

      // Verify all accounts were created
      expect(
        keyring.getAccountByAddress(batch1Accounts[0]?.address ?? ''),
      ).toBeDefined();
      expect(
        keyring.getAccountByAddress(batch2Accounts[0]?.address ?? ''),
      ).toBeDefined();
      expect(
        keyring.getAccountByAddress(batch3Accounts[0]?.address ?? ''),
      ).toBeDefined();

      // saveState is not called by createAccounts (persistence is handled by the caller)
      expect(mockCallbacks.saveState).not.toHaveBeenCalled();
    });

    it('does not create duplicate keyrings for concurrent calls targeting a new snap', async () => {
      const newSnapId = 'local:snap.concurrent-new' as SnapId;

      const batch1Account: KeyringAccount = {
        ...newEthEoaAccount,
        id: 'd1000000-0000-4000-a000-000000000001',
        address: '0xd100000000000000000000000000000000000001',
      };
      const batch2Account: KeyringAccount = {
        ...newEthEoaAccount,
        id: 'e2000000-0000-4000-a000-000000000002',
        address: '0xe200000000000000000000000000000000000002',
      };

      mockCallbacks.addressExists.mockResolvedValue(false);
      mockCallbacks.saveState.mockClear();

      mockMessengerHandleRequest({
        [KeyringRpcMethod.CreateAccounts]: jest
          .fn()
          .mockResolvedValueOnce([batch1Account])
          .mockResolvedValueOnce([batch2Account]),
      });

      const options: CreateAccountOptions = {
        type: AccountCreationType.Bip44DeriveIndex,
        entropySource,
        groupIndex: 0,
      };

      // Two concurrent calls for a snap that has no keyring yet — exercises the
      // double-check inside #getOrCreateKeyringLock so only one SnapKeyringV2
      // is ever created for newSnapId.
      const [result1, result2] = await Promise.all([
        keyring.createAccounts(newSnapId, options),
        keyring.createAccounts(newSnapId, options),
      ]);

      expect(result1).toStrictEqual([batch1Account]);
      expect(result2).toStrictEqual([batch2Account]);

      expect(keyring.getAccountByAddress(batch1Account.address)).toBeDefined();
      expect(keyring.getAccountByAddress(batch2Account.address)).toBeDefined();
    });
  });

  describe('resolveAccountAddress', () => {
    const scope = toCaipChainId(
      KnownCaipNamespace.Eip155,
      executionContext.chainId,
    );
    const address = '0x0c54fccd2e384b4bb6f2e405bf5cbc15a017aafb';
    const request: JsonRpcRequest = {
      id: '3d8a0bda-285c-4551-abe8-f52af39d3095',
      jsonrpc: '2.0',
      method: EthMethod.SignTransaction,
      params: {
        from: address,
        to: 'someone-else',
      },
    };

    it('returns a resolved address', async () => {
      const mockResponse = {
        address: `${scope}:${address}`,
      };
      mockMessenger.handleRequest.mockReturnValueOnce(mockResponse);

      const resolved = await keyring.resolveAccountAddress(
        snapId,
        scope,
        request,
      );

      expect(resolved).toStrictEqual(mockResponse);
      expect(mockMessenger.handleRequest).toHaveBeenCalledWith({
        handler: 'onKeyringRequest',
        origin: 'metamask',
        request: {
          id: expect.any(String),
          jsonrpc: '2.0',
          method: 'keyring_resolveAccountAddress',
          params: {
            scope,
            request,
          },
        },
        snapId,
      });
    });

    it('returns `null` if no address has been resolved', async () => {
      mockMessenger.handleRequest.mockReturnValueOnce(null);

      const resolved = await keyring.resolveAccountAddress(
        snapId,
        scope,
        request,
      );

      expect(resolved).toBeNull();
    });

    it('throws an error if the Snap ID is not know from the keyring', async () => {
      const badSnapId = 'local:bad-snap-id' as SnapId;

      await expect(
        keyring.resolveAccountAddress(badSnapId, scope, request),
      ).rejects.toThrow(
        `Unable to resolve account address: unknown Snap ID: ${badSnapId}`,
      );
    });
  });

  describe('submitRequest', () => {
    const account = ethEoaAccount1;
    const scope = EthScope.Testnet;
    const method = EthMethod.SignTransaction;
    const params = {
      from: 'me',
      to: 'you',
    };

    it('submits a request', async () => {
      const origin = 'test';

      mockMessenger.handleRequest.mockResolvedValue({
        pending: false,
        result: null,
      });

      await keyring.submitRequest({
        origin,
        account: account.id,
        method,
        params,
        scope,
      });

      expect(mockMessenger.handleRequest).toHaveBeenCalledWith({
        handler: 'onKeyringRequest',
        origin: 'metamask',
        request: {
          id: expect.any(String),
          jsonrpc: '2.0',
          method: 'keyring_submitRequest',
          params: {
            id: expect.any(String),
            scope,
            origin,
            account: account.id,
            request: {
              method,
              params,
            },
          },
        },
        snapId,
      });
    });

    it('submits a request (v1)', async () => {
      const origin = 'test';

      // <7.0.0, when `KeyringRequest.origin` got introduced.
      mockMessenger.isMinimumPlatformVersion.mockReturnValue(false);
      mockMessenger.handleRequest.mockResolvedValue({
        pending: false,
        result: null,
      });

      await keyring.submitRequest({
        origin,
        account: account.id,
        method,
        params,
        scope,
      });

      expect(mockMessenger.handleRequest).toHaveBeenCalledWith({
        handler: 'onKeyringRequest',
        origin: 'metamask',
        request: {
          id: expect.any(String),
          jsonrpc: '2.0',
          method: 'keyring_submitRequest',
          params: {
            id: expect.any(String),
            scope,
            // No origin.
            account: account.id,
            request: {
              method,
              params,
            },
          },
        },
        snapId,
      });
    });

    it('submits a request (v2)', async () => {
      const origin = 'test';

      // <12.0.0, when `KeyringRequest.originMetadata` got introduced.
      mockMessenger.isMinimumPlatformVersion.mockImplementation(
        (_, version) =>
          version === PLATFORM_VERSION_FOR_KEYRING_REQUEST_WITH_ORIGIN,
      );
      mockMessenger.handleRequest.mockResolvedValue({
        pending: false,
        result: null,
      });

      await keyring.submitRequest({
        origin,
        account: account.id,
        method,
        params,
        scope,
      });

      expect(mockMessenger.handleRequest).toHaveBeenCalledWith({
        handler: 'onKeyringRequest',
        origin: 'metamask',
        request: {
          id: expect.any(String),
          jsonrpc: '2.0',
          method: 'keyring_submitRequest',
          params: {
            id: expect.any(String),
            scope,
            account: account.id,
            // No originMetadata.
            origin,
            request: {
              method,
              params,
            },
          },
        },
        snapId,
      });
    });

    it('includes originMetadata in the request when provided and platform supports it', async () => {
      const origin = uuid();
      const originMetadata: OriginMetadata = {
        transport: 'WalletConnect',
        selfReportedOrigin: 'test',
      };

      mockMessenger.handleRequest.mockResolvedValue({
        pending: false,
        result: null,
      });

      await keyring.submitRequest({
        origin,
        originMetadata,
        account: account.id,
        method,
        params,
        scope,
      });

      expect(mockMessenger.handleRequest).toHaveBeenCalledWith({
        handler: 'onKeyringRequest',
        origin: 'metamask',
        request: {
          id: expect.any(String),
          jsonrpc: '2.0',
          method: 'keyring_submitRequest',
          params: {
            id: expect.any(String),
            scope,
            origin,
            originMetadata,
            account: account.id,
            request: { method, params },
          },
        },
        snapId,
      });
    });

    it('strips originMetadata from the request for platforms that do not support it (v2)', async () => {
      const origin = uuid();
      const originMetadata: OriginMetadata = {
        transport: 'WalletConnect',
        selfReportedOrigin: 'test',
      };

      // <12.0.0, when `KeyringRequest.originMetadata` got introduced.
      mockMessenger.isMinimumPlatformVersion.mockImplementation(
        (_, version) =>
          version === PLATFORM_VERSION_FOR_KEYRING_REQUEST_WITH_ORIGIN,
      );
      mockMessenger.handleRequest.mockResolvedValue({
        pending: false,
        result: null,
      });

      await keyring.submitRequest({
        origin,
        originMetadata,
        account: account.id,
        method,
        params,
        scope,
      });

      expect(mockMessenger.handleRequest).toHaveBeenCalledWith({
        handler: 'onKeyringRequest',
        origin: 'metamask',
        request: {
          id: expect.any(String),
          jsonrpc: '2.0',
          method: 'keyring_submitRequest',
          params: {
            id: expect.any(String),
            scope,
            account: account.id,
            // No originMetadata.
            origin,
            request: { method, params },
          },
        },
        snapId,
      });
    });

    it('strips originMetadata from the request for oldest platforms (v1)', async () => {
      const origin = uuid();
      const originMetadata: OriginMetadata = {
        transport: 'WalletConnect',
        selfReportedOrigin: 'test',
      };

      // <7.0.0, when `KeyringRequest.origin` got introduced.
      mockMessenger.isMinimumPlatformVersion.mockReturnValue(false);
      mockMessenger.handleRequest.mockResolvedValue({
        pending: false,
        result: null,
      });

      await keyring.submitRequest({
        origin,
        originMetadata,
        account: account.id,
        method,
        params,
        scope,
      });

      expect(mockMessenger.handleRequest).toHaveBeenCalledWith({
        handler: 'onKeyringRequest',
        origin: 'metamask',
        request: {
          id: expect.any(String),
          jsonrpc: '2.0',
          method: 'keyring_submitRequest',
          params: {
            id: expect.any(String),
            scope,
            // No origin.
            // No originMetadata.
            account: account.id,
            request: { method, params },
          },
        },
        snapId,
      });
    });

    it('throws an error for asynchronous request', async () => {
      mockMessenger.handleRequest.mockResolvedValue({
        pending: true,
      });

      await expect(
        keyring.submitRequest({
          origin: 'test',
          account: account.id,
          method,
          params,
          scope,
        }),
      ).rejects.toThrow(regexForUUIDInRequiredSyncErrorMessage);
    });

    it('throws an error when using an unknown account id', async () => {
      const unknownAccountId = 'unknown-account-id';

      await expect(
        keyring.submitRequest({
          origin: 'test',
          account: unknownAccountId,
          method,
          params,
          scope,
        }),
      ).rejects.toThrow(
        `Unable to get account: unknown account ID: '${unknownAccountId}'`,
      );
    });

    it('throws an error when the method is not supported by the account', async () => {
      const unknownAccountMethod = EthMethod.PrepareUserOperation; // Not available for EOAs.

      await expect(
        keyring.submitRequest({
          origin: 'test',
          account: account.id,
          method: unknownAccountMethod,
          params,
          scope,
        }),
      ).rejects.toThrow(
        `Method '${unknownAccountMethod}' not supported for account ${account.address}`,
      );
    });

    it('throws an error if origin is not being passed', async () => {
      await expect(
        keyring.submitRequest({
          // No origin
          account: account.id,
          method: EthMethod.PersonalSign,
          params,
          scope,
        } as unknown as Parameters<SnapKeyring['submitRequest']>[0]),
      ).rejects.toThrow('An `origin` is required');
    });

    it('throws an error if origin is empty', async () => {
      await expect(
        keyring.submitRequest({
          origin: '',
          account: account.id,
          method: EthMethod.PersonalSign,
          params,
          scope,
        }),
      ).rejects.toThrow('An `origin` is required');
    });
  });

  describe('prepareUserOperation', () => {
    const mockIntents = [
      {
        to: '0x0c54fccd2e384b4bb6f2e405bf5cbc15a017aafb' as Hex,
        value: '0x0',
        data: '0x',
      },
    ];

    const mockExpectedUserOp: EthBaseUserOperation = {
      callData: '0x70641a22000000000000000000000000f3de3c0d654fda23da',
      initCode: '0x',
      nonce: '0x1',
      gasLimits: {
        callGasLimit: '0x58a83',
        verificationGasLimit: '0xe8c4',
        preVerificationGas: '0xc57c',
      },
      dummySignature: '0x',
      dummyPaymasterAndData: '0x',
      bundlerUrl: 'https://bundler.example.com/rpc',
    };

    it('calls eth_prepareUserOperation', async () => {
      mockMessenger.handleRequest.mockReturnValueOnce({
        pending: false,
        result: mockExpectedUserOp,
      });

      await keyring.prepareUserOperation(
        ethErc4337Account.address,
        mockIntents,
        executionContext,
      );

      expect(mockMessenger.handleRequest).toHaveBeenCalledWith({
        handler: 'onKeyringRequest',
        origin: 'metamask',
        request: {
          id: expect.any(String),
          jsonrpc: '2.0',
          method: 'keyring_submitRequest',
          params: {
            id: expect.any(String),
            scope: toCaipChainId(
              KnownCaipNamespace.Eip155,
              executionContext.chainId,
            ),
            origin: 'metamask',
            account: ethErc4337Account.id,
            request: {
              method: 'eth_prepareUserOperation',
              params: mockIntents,
            },
          },
        },
        snapId: 'local:snap.mock',
      });
    });

    it('throws error if an pending response is returned from the Snap', async () => {
      mockMessenger.handleRequest.mockReturnValueOnce({
        pending: true,
      });

      await expect(
        keyring.prepareUserOperation(
          ethErc4337Account.address,
          mockIntents,
          executionContext,
        ),
      ).rejects.toThrow(regexForUUIDInRequiredSyncErrorMessage);
    });
  });

  describe('patchUserOperation', () => {
    const mockUserOp: EthUserOperation = {
      sender: ethErc4337Account.address,
      callData: '0x70641a22000000000000000000000000f3de3c0d654fda23da',
      initCode: '0x',
      nonce: '0x1',
      callGasLimit: '0x58a83',
      verificationGasLimit: '0xe8c4',
      preVerificationGas: '0xc57c',
      maxFeePerGas: '0x87f0878c0',
      maxPriorityFeePerGas: '0x1dcd6500',
      signature: '0x',
      paymasterAndData: '0x',
    };

    const mockExpectedPatch: EthUserOperationPatch = {
      paymasterAndData: '0x1234',
    };

    it('calls eth_patchUserOperation', async () => {
      mockMessenger.handleRequest.mockReturnValueOnce({
        pending: false,
        result: mockExpectedPatch,
      });

      await keyring.patchUserOperation(
        ethErc4337Account.address,
        mockUserOp,
        executionContext,
      );

      expect(mockMessenger.handleRequest).toHaveBeenCalledWith({
        handler: 'onKeyringRequest',
        origin: 'metamask',
        request: {
          id: expect.any(String),
          jsonrpc: '2.0',
          method: 'keyring_submitRequest',
          params: {
            id: expect.any(String),
            scope: toCaipChainId(
              KnownCaipNamespace.Eip155,
              executionContext.chainId,
            ),
            origin: 'metamask',
            account: ethErc4337Account.id,
            request: {
              method: 'eth_patchUserOperation',
              params: [mockUserOp],
            },
          },
        },
        snapId: 'local:snap.mock',
      });
    });

    it('throws error if an pending response is returned from the Snap', async () => {
      mockMessenger.handleRequest.mockReturnValueOnce({
        pending: true,
      });

      await expect(
        keyring.patchUserOperation(
          ethErc4337Account.address,
          mockUserOp,
          executionContext,
        ),
      ).rejects.toThrow(regexForUUIDInRequiredSyncErrorMessage);
    });
  });

  describe('isAnyAccountTypeAllowed', () => {
    it('does not allow the creation of a generic account', async () => {
      keyring = new SnapKeyring({
        messenger: mockSnapKeyringMessenger,
        callbacks: mockCallbacks,
        isAnyAccountTypeAllowed: false,
      });

      // Try to create a generic account
      await expect(
        keyring.handleKeyringSnapMessage(snapId, {
          method: KeyringEvent.AccountCreated,
          params: {
            account: anyGenericAccount,
          },
        }),
      ).rejects.toThrow(
        `Cannot create generic account '${anyGenericAccount.id}'`,
      );
    });

    it('does not allow a non-generic account to be made generic', async () => {
      keyring = new SnapKeyring({
        messenger: mockSnapKeyringMessenger,
        callbacks: mockCallbacks,
        isAnyAccountTypeAllowed: false,
      });

      // First create a non-generic account
      await keyring.handleKeyringSnapMessage(snapId, {
        method: KeyringEvent.AccountCreated,
        params: {
          account: ethEoaAccount1,
        },
      });

      // Then try to update it to a generic account type
      await expect(
        keyring.handleKeyringSnapMessage(snapId, {
          method: KeyringEvent.AccountUpdated,
          params: {
            account: {
              ...ethEoaAccount1,
              type: AnyAccountType.Account,
            },
          },
        }),
      ).rejects.toThrow(`Cannot update generic account '${ethEoaAccount1.id}'`);
    });

    it('does not allow a generic account to have the methods updated', async () => {
      keyring = new SnapKeyring({
        messenger: mockSnapKeyringMessenger,
        callbacks: mockCallbacks,
        isAnyAccountTypeAllowed: false,
      });

      // First create a generic account
      await keyring.deserialize({
        accounts: {
          [anyGenericAccount.id]: {
            account: anyGenericAccount,
            snapId,
          },
        },
      });

      // Then try to update its methods
      await expect(
        keyring.handleKeyringSnapMessage(snapId, {
          method: KeyringEvent.AccountUpdated,
          params: {
            account: {
              ...anyGenericAccount,
              methods: [EthMethod.PersonalSign], // Try to add some methods
            },
          },
        }),
      ).rejects.toThrow(
        `Cannot update generic account '${anyGenericAccount.id}'`,
      );
    });
  });

  describe('v2 snap error paths', () => {
    const v2SnapId = 'local:snap.v2mock' as SnapId;
    let v2Keyring: SnapKeyring;

    beforeEach(async () => {
      // After the outer beforeEach resets mockMessenger.get, configure it to
      // return capabilities for the v2 snap so inner SnapKeyring treats it as
      // a v2 snap (v1 === undefined).
      mockMessenger.get.mockImplementation((id: SnapId) =>
        id === v2SnapId
          ? {
              manifest: {
                initialPermissions: {
                  'endowment:keyring': {
                    capabilities: { scopes: [EthScope.Eoa] },
                  },
                },
              },
            }
          : undefined,
      );

      v2Keyring = new SnapKeyring({
        messenger: mockSnapKeyringMessenger,
        callbacks: mockCallbacks,
        isAnyAccountTypeAllowed: true,
      });

      // Load an account for the v2 snap so #snapKeyrings and #accountIndex are
      // populated, enabling tests for address-based methods.
      await v2Keyring.deserialize({
        accounts: {
          [ethEoaAccount1.id]: { account: ethEoaAccount1, snapId: v2SnapId },
        },
      });
    });

    it('handleKeyringSnapMessage throws for a v2 snap', async () => {
      await expect(
        v2Keyring.handleKeyringSnapMessage(v2SnapId, {
          method: KeyringEvent.AccountUpdated,
          params: { account: ethEoaAccount1 },
        }),
      ).rejects.toThrow(`Snap '${v2SnapId}' does not support v1 messages`);
    });

    it('createAccount throws for a v2 snap', async () => {
      await expect(v2Keyring.createAccount(v2SnapId, {})).rejects.toThrow(
        `Snap '${v2SnapId}' does not support v1 account creation`,
      );
    });

    it('resolveAccountAddress throws for a v2 snap', async () => {
      await expect(
        v2Keyring.resolveAccountAddress(v2SnapId, EthScope.Eoa, {
          id: 1,
          jsonrpc: '2.0',
          method: 'eth_sign',
        } as JsonRpcRequest),
      ).rejects.toThrow(
        `Snap '${v2SnapId}' does not support v1 address resolution`,
      );
    });

    it('submitRequest throws for a v2 snap', async () => {
      await expect(
        v2Keyring.submitRequest({
          origin: 'metamask',
          account: ethEoaAccount1.id,
          method: EthMethod.Sign,
          scope: EthScope.Eoa,
        }),
      ).rejects.toThrow(`Snap '${v2SnapId}' does not support v1 requests`);
    });

    it('signTransaction throws for a v2 snap', async () => {
      await expect(
        v2Keyring.signTransaction(
          ethEoaAccount1.address,
          createTx({ type: '0x0' }),
        ),
      ).rejects.toThrow(`Snap '${v2SnapId}' does not support v1 signing`);
    });

    it('signTypedData throws for a v2 snap', async () => {
      await expect(
        v2Keyring.signTypedData(ethEoaAccount1.address, []),
      ).rejects.toThrow(`Snap '${v2SnapId}' does not support v1 signing`);
    });

    it('signMessage throws for a v2 snap', async () => {
      await expect(
        v2Keyring.signMessage(ethEoaAccount1.address, '0xdeadbeef'),
      ).rejects.toThrow(`Snap '${v2SnapId}' does not support v1 signing`);
    });

    it('signPersonalMessage throws for a v2 snap', async () => {
      await expect(
        v2Keyring.signPersonalMessage(ethEoaAccount1.address, '0xdeadbeef'),
      ).rejects.toThrow(`Snap '${v2SnapId}' does not support v1 signing`);
    });

    it('prepareUserOperation throws for a v2 snap', async () => {
      await expect(
        v2Keyring.prepareUserOperation(
          ethEoaAccount1.address,
          [],
          executionContext,
        ),
      ).rejects.toThrow(
        `Snap '${v2SnapId}' does not support v1 prepareUserOperation`,
      );
    });

    it('patchUserOperation throws for a v2 snap', async () => {
      await expect(
        v2Keyring.patchUserOperation(
          ethEoaAccount1.address,
          {} as EthUserOperation,
          executionContext,
        ),
      ).rejects.toThrow(
        `Snap '${v2SnapId}' does not support v1 patchUserOperation`,
      );
    });

    it('signUserOperation throws for a v2 snap', async () => {
      await expect(
        v2Keyring.signUserOperation(
          ethEoaAccount1.address,
          {} as EthUserOperation,
          executionContext,
        ),
      ).rejects.toThrow(
        `Snap '${v2SnapId}' does not support v1 signUserOperation`,
      );
    });
  });
});
