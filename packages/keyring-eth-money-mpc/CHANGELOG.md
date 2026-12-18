# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Declare `version: KeyringVersion.V2` in the keyring capabilities to advertise support for `deleteAccounts` ([#779](https://github.com/MetaMask/accounts/pull/779))

## [1.0.1]

### Changed

- Bump `@metamask/utils` from `^11.11.0` to `^12.1.0` ([#773](https://github.com/MetaMask/accounts/pull/773))
- Import the moved helpers from `@metamask/byte-utils` and `@metamask/type-utils` instead of `@metamask/utils` ([#774](https://github.com/MetaMask/accounts/pull/774))
- Bump `@metamask/keyring-api` from `^24.4.1` to `^24.4.2` ([#777](https://github.com/MetaMask/accounts/pull/777))
- Bump `@metamask/keyring-sdk` from `^5.0.0` to `^5.0.1` ([#777](https://github.com/MetaMask/accounts/pull/777))
- Bump `@metamask/keyring-utils` from `^6.0.0` to `^6.0.1` ([#777](https://github.com/MetaMask/accounts/pull/777))
- Bump `@metamask/account-api` from `^2.2.2` to `^2.2.3` ([#777](https://github.com/MetaMask/accounts/pull/777))

## [1.0.0]

### Changed

- We now consider this package to be stable ([#776](https://github.com/MetaMask/accounts/pull/776))

## [0.5.2]

### Changed

- Bump `@metamask/account-api` from `^2.2.0` to `^2.2.2` ([#764](https://github.com/MetaMask/accounts/pull/764), [#766](https://github.com/MetaMask/accounts/pull/766))
- Bump `@metamask/keyring-api` from `^24.4.0` to `^24.4.1` ([#766](https://github.com/MetaMask/accounts/pull/766))
- Bump `@metamask/keyring-sdk` from `^4.3.1` to `^5.0.0` ([#766](https://github.com/MetaMask/accounts/pull/766))
- Bump `@metamask/keyring-utils` from `^5.0.0` to `^6.0.0` ([#766](https://github.com/MetaMask/accounts/pull/766))

## [0.5.1]

### Changed

- Bump `@metamask/eth-sig-util` from `^10.0.0` to `^11.0.0` ([#762](https://github.com/MetaMask/accounts/pull/762), [#763](https://github.com/MetaMask/accounts/pull/763))
- Bump `@metamask/keyring-sdk` from `^4.3.0` to `^4.3.1` ([#763](https://github.com/MetaMask/accounts/pull/763))
- Bump `@metamask/keyring-api` from `^24.3.0` to `^24.4.0` ([#762](https://github.com/MetaMask/accounts/pull/762), [#763](https://github.com/MetaMask/accounts/pull/763))

## [0.5.0]

### Added

- Add a read-only mode for clients without MFA ([#722](https://github.com/MetaMask/accounts/pull/722))
  - With `isMfaAvailable: false`, `setup` reads the address of the active key from `check-key-share` with a profile token without 2FA, and stores only the address.
  - Signing, `rotateKeyShares`, `checkKeyShare` and `syncKeyShare` throw before any network call.
  - A read-only keyring keeps a full persisted state, but does not sign with it.
  - A read/write keyring that loads an address-only state imports the key share on `setup`, and throws if the imported address differs.
  - The V2 `MpcMoneyKeyring` returns read-only accounts without methods.
  - Add `isReadOnly` to the `MpcMoneyKeyring` contract.
  - `CheckKeyShareResult` includes the optional `publicKey` of the latest share.

### Changed

- **BREAKING:** Require the `isMfaAvailable` constructor option ([#722](https://github.com/MetaMask/accounts/pull/722))
  - Pass `true` to keep the current behavior.
- Call `check-key-share` with `GET` instead of `POST` ([#717](https://github.com/MetaMask/accounts/pull/717))
  - Requires an MPC backend that serves `GET /v1/check-key-share`.
- The V2 `createAccounts` always runs the inner `setup`, which is a no-op once the keyring is set up ([#722](https://github.com/MetaMask/accounts/pull/722))

## [0.4.0]

### Changed

- **BREAKING:** Replace `getBackupEncryptionKey` with `getPrimaryMnemonic` and derive device-share backup keys using the SDK and shared purpose registry ([#707](https://github.com/MetaMask/accounts/pull/707), [#719](https://github.com/MetaMask/accounts/pull/719))
  - Return the primary mnemonic as UTF-8 byte values from the new callback; it takes no arguments.
  - Backups encrypted with a different key must be re-encrypted before switching.
  - Clear derived wrapping-key buffers after backup encryption or decryption, including on failure.
- Bump `@metamask/key-derivation-purposes` from `^0.0.0` to `^0.1.0` ([#720](https://github.com/MetaMask/accounts/pull/720))
- Bump `@metamask/keyring-sdk` from `^4.2.1` to `^4.3.0` ([#720](https://github.com/MetaMask/accounts/pull/720))

### Removed

- **BREAKING:** Remove the `isMfaRequired` option, so the backend alone decides whether a signature requires MFA ([#703](https://github.com/MetaMask/accounts/pull/703))
  - Signing first calls `/sign` with a profile token without 2FA, and only requests a 2FA token when the backend responds with `mfa_required`.
  - Clients no longer prompt for MFA because their copy of `@metamask/money-account-mfa-whitelist` is older than the backend's.
  - Stop passing `isMfaRequired` to the keyring constructor.
- Remove the `@metamask/money-account-mfa-whitelist` dependency ([#705](https://github.com/MetaMask/accounts/pull/705))
  - `MoneyAccountSignatureRequest` is defined in this package.

## [0.3.1]

### Changed

- Bump `@metamask/keyring-sdk` from `^4.1.0` to `^4.2.1` ([#694](https://github.com/MetaMask/accounts/pull/694), [#700](https://github.com/MetaMask/accounts/pull/700))
- Bump `@metamask/eth-sig-util` from `^9.0.0` to `^10.0.0` ([#696](https://github.com/MetaMask/accounts/pull/696))

## [0.3.0]

### Changed

- **BREAKING:** Replace `getMfaWhitelistConfig` with an `isMfaRequired` callback that decides whether a signature requires MFA ([#689](https://github.com/MetaMask/accounts/pull/689))
  - The keyring no longer calls `getMfaRequirement`.
  - Omitting the callback, or a callback that throws, still requires MFA.
  - Replace the `MfaWhitelistConfig` re-export with `MoneyAccountSignatureRequest`.
- Bump `@metamask/keyring-sdk` from `^4.0.0` to `^4.1.0` ([#686](https://github.com/MetaMask/accounts/pull/686))
- Bump `@metamask/mfa-wallet-network` from `^0.1.0` to `^0.2.0` ([#688](https://github.com/MetaMask/accounts/pull/688))
  - Noise transport keys no longer match peers on `0.1.0`.
- Bump `@metamask/mfa-wallet-cl24` and `@metamask/mfa-wallet-interface` from `^0.1.0` to `^0.2.0` ([#688](https://github.com/MetaMask/accounts/pull/688))
  - Key creation and rotation take custodian share bindings.
  - Import and sync keep the stored key share, which no longer includes a party mapping.
  - Key shares persisted by `0.1.0` still deserialize; `partyMapping` is omitted on the next serialize.

### Fixed

- Sign plain-text messages in `signPersonalMessage` as UTF-8 instead of throwing ([#687](https://github.com/MetaMask/accounts/pull/687))
  - Treat `0x` as an empty hex string, matching the HD keyring.
- Serialize `bigint` values in the cloud signature request as decimal strings instead of throwing ([#687](https://github.com/MetaMask/accounts/pull/687))

## [0.2.0]

### Added

- Skip MFA for whitelisted signature requests, and retry with a 2FA token when the backend returns `mfa_required` ([#670](https://github.com/MetaMask/accounts/pull/670))

### Changed

- Replace `init` with an explicit `setup` method that runs key generation or import, inferring the mode from the backend ([#679](https://github.com/MetaMask/accounts/pull/679), [#681](https://github.com/MetaMask/accounts/pull/681))
  - The mode is inferred on every `setup` call: `import` when an active epoch exists for the profile, `create` otherwise.
  - Use mode `create` if the backend has only pending share or backup.
  - The V2 `createAccounts` no longer accepts a `mode` option.
  - Remove the `MpcMoneyKeyringSetupMode` export.
  - `deserialize` no longer accepts `{ mode }` setup params.
  - `serialize` no longer includes `{ mode }`; the keyring state is either empty (`{}`) or initialized.

## [0.1.1]

### Changed

- Use `MpcAccount<KeyringAccount>` for the accounts returned by the V2 `MpcMoneyKeyring` ([#677](https://github.com/MetaMask/accounts/pull/677))
- Mark accounts as non-exportable by setting the `exportable` account option to `false` ([#676](https://github.com/MetaMask/accounts/pull/676))
- Bump `@metamask/account-api` from `^2.1.1` to `^2.2.0` ([#678](https://github.com/MetaMask/accounts/pull/678))

## [0.1.0]

### Added

- Initial release of `@metamask/eth-money-mpc-keyring` ([#627](https://github.com/MetaMask/accounts/pull/627), [#641](https://github.com/MetaMask/accounts/pull/641), [#673](https://github.com/MetaMask/accounts/pull/673))

### Changed

- Bump `@metamask/keyring-api` from `^24.2.0` to `^24.3.0` ([#674](https://github.com/MetaMask/accounts/pull/674))

[Unreleased]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-mpc-keyring@1.0.1...HEAD
[1.0.1]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-mpc-keyring@1.0.0...@metamask/eth-money-mpc-keyring@1.0.1
[1.0.0]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-mpc-keyring@0.5.2...@metamask/eth-money-mpc-keyring@1.0.0
[0.5.2]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-mpc-keyring@0.5.1...@metamask/eth-money-mpc-keyring@0.5.2
[0.5.1]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-mpc-keyring@0.5.0...@metamask/eth-money-mpc-keyring@0.5.1
[0.5.0]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-mpc-keyring@0.4.0...@metamask/eth-money-mpc-keyring@0.5.0
[0.4.0]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-mpc-keyring@0.3.1...@metamask/eth-money-mpc-keyring@0.4.0
[0.3.1]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-mpc-keyring@0.3.0...@metamask/eth-money-mpc-keyring@0.3.1
[0.3.0]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-mpc-keyring@0.2.0...@metamask/eth-money-mpc-keyring@0.3.0
[0.2.0]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-mpc-keyring@0.1.1...@metamask/eth-money-mpc-keyring@0.2.0
[0.1.1]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-mpc-keyring@0.1.0...@metamask/eth-money-mpc-keyring@0.1.1
[0.1.0]: https://github.com/MetaMask/accounts/releases/tag/@metamask/eth-money-mpc-keyring@0.1.0
