# MPC Money Keyring

A Keyring for Ethereum money accounts that uses Multi-Party Computation (MPC) for key management and signing, built on top of the [MFA Wallet SDK](https://github.com/MetaMask/mfa-wallet-sdk).

The default export is the V1 `MpcMoneyKeyring` implementation. A V2 adapter that wraps it is available from `@metamask/eth-money-mpc-keyring/v2`.

## Atomic state updates

`MpcMoneyKeyring` extends `AtomicKeyring` and requires an `updater` constructor option.
Use a `KeyringController` version with atomic-keyring support and register an atomic builder that forwards the controller's updater:

```typescript
import type { KeyringBuilderContext } from '@metamask/keyring-controller';

import { MpcMoneyKeyring } from '@metamask/eth-money-mpc-keyring';

// options contains the remaining MpcMoneyKeyringOpts constructor options.
const builder = Object.assign(
  ({ update }: KeyringBuilderContext) =>
    new MpcMoneyKeyring({ ...options, updater: update }),
  { type: MpcMoneyKeyring.type, atomic: true as const },
);
```

Setup, signing, rotation, and sync hold the keyring's own write lock, not the controller mutex.
Share checks use a shared read lock.
The controller mutex is acquired only for state commits through the updater.
This includes address-only setup in read-only mode.
The V2 adapter delegates to the same atomic V1 instance and needs no separate updater.

`serialize` and `getAccounts` return the current state without waiting for network operations.
Committed updates survive later operation errors. Existing serialized states remain compatible.
Setup must still be called explicitly after registration, outside construction or vault restoration.

## MFA

The backend decides which signature requests require MFA, using [`getMfaRequirement`](https://github.com/MetaMask/core/tree/main/packages/money-account-mfa-whitelist). The keyring doesn't check the request itself, so the backend can change its whitelist without a client update.

The keyring first calls `/sign` with a profile token without 2FA, and sends the original request with the hash. When the request requires MFA, `/sign` responds with `{ "code": "mfa_required" }`. The keyring then requests a 2FA profile token for the hash and calls `/sign` once more.

Key generation, import, share rotation, share sync, and transaction signing always use a 2FA token.

## Read-only mode

Pass `isMfaAvailable` when constructing the keyring. Derive it from the client's MFA feature flag.

With `isMfaAvailable: false`, the keyring never requests a 2FA token:

- `setup` calls `check-key-share` with a profile token without 2FA. It stores only the address derived from the returned `publicKey`.
- `setup` throws when the profile has no active key.
- Signing, `rotateKeyShares`, `checkKeyShare`, and `syncKeyShare` throw.
- The V2 adapter returns the account without methods.

A read-only keyring that loads a full persisted state keeps it, but doesn't sign with it.

When MFA becomes available, construct the keyring with `isMfaAvailable: true` and call `setup` (or the V2 `createAccounts`). The keyring imports the key share with a 2FA token. It throws if the imported address differs from the stored one.

## Device-share backups

Provide `getPrimaryMnemonic: () => Promise<number[]>` when constructing the keyring.
The callback takes no arguments and returns the wallet's primary mnemonic as UTF-8 byte values.

The keyring uses the SDK's MetaMask-specific BIP-85 profile through `KeyRoot.fromMnemonic` and `root.deriveSecret`:

- **Index:** `0`, independent of share epochs.
- **Length:** `32` bytes.
- **Purpose:** `Purpose.MoneyAccountMpcDeviceShareWrappingKey` (`metamask:money-account:mpc:device-share:wrapping-key:v1`).

The keyring destroys the temporary root on success or failure.
It uses the derived secret to encrypt serialized backups with AES-256-GCM, not AES-KW or AES-KWP.
Each backup uses a fresh random 96-bit IV. Decryption rejects authentication failures.

Recovery requires the same primary mnemonic.
Backups from `getBackupEncryptionKey` remain compatible only if that callback returned the same key.
Otherwise, re-encrypt existing backups before switching.

## Installation

`yarn add @metamask/eth-money-mpc-keyring`

or

`npm install @metamask/eth-money-mpc-keyring`

## Contributing

This package is part of a monorepo. Instructions for contributing can be found in the [monorepo README](https://github.com/MetaMask/accounts#readme).
