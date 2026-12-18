# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Declare `version: KeyringVersion.V2` in the keyring capabilities to advertise support for `deleteAccounts` ([#779](https://github.com/MetaMask/accounts/pull/779))

## [5.0.3]

### Changed

- Import the moved helpers from `@metamask/byte-utils` and `@metamask/type-utils` instead of `@metamask/utils` ([#774](https://github.com/MetaMask/accounts/pull/774))
- Bump `@metamask/eth-hd-keyring` from `^17.0.0` to `^17.0.1` ([#777](https://github.com/MetaMask/accounts/pull/777))
- Bump `@metamask/keyring-api` from `^24.4.1` to `^24.4.2` ([#777](https://github.com/MetaMask/accounts/pull/777))
- Bump `@metamask/keyring-sdk` from `^5.0.0` to `^5.0.1` ([#777](https://github.com/MetaMask/accounts/pull/777))
- Bump `@metamask/keyring-utils` from `^6.0.0` to `^6.0.1` ([#777](https://github.com/MetaMask/accounts/pull/777))

## [5.0.2]

### Changed

- Bump `@metamask/eth-hd-keyring` from `^16.0.1` to `^17.0.0` ([#766](https://github.com/MetaMask/accounts/pull/766))
- Bump `@metamask/keyring-api` from `^24.4.0` to `^24.4.1` ([#766](https://github.com/MetaMask/accounts/pull/766))
- Bump `@metamask/keyring-sdk` from `^4.3.1` to `^5.0.0` ([#766](https://github.com/MetaMask/accounts/pull/766))
- Bump `@metamask/keyring-utils` from `^5.0.0` to `^6.0.0` ([#766](https://github.com/MetaMask/accounts/pull/766))

## [5.0.1]

### Changed

- Bump `@metamask/eth-sig-util` from `^10.0.0` to `^11.0.0` ([#762](https://github.com/MetaMask/accounts/pull/762), [#763](https://github.com/MetaMask/accounts/pull/763))
- Bump `@metamask/keyring-sdk` from `^4.2.1` to `^4.3.1` ([#720](https://github.com/MetaMask/accounts/pull/720), [#762](https://github.com/MetaMask/accounts/pull/762), [#763](https://github.com/MetaMask/accounts/pull/763))
- Bump `@metamask/eth-hd-keyring` from `^16.0.0` to `^16.0.1` ([#763](https://github.com/MetaMask/accounts/pull/763))
- Bump `@metamask/keyring-api` from `^24.3.0` to `^24.4.0` ([#762](https://github.com/MetaMask/accounts/pull/762), [#763](https://github.com/MetaMask/accounts/pull/763))

## [5.0.0]

### Changed

- **BREAKING:** Remove `cryptographicFunctions` option from `MoneyKeyringOptions` ([#699](https://github.com/MetaMask/accounts/pull/699))
- Bump `@metamask/keyring-sdk` from `^4.0.0` to `^4.2.1` ([#686](https://github.com/MetaMask/accounts/pull/686), [#694](https://github.com/MetaMask/accounts/pull/694), [#700](https://github.com/MetaMask/accounts/pull/700))
- Bump `@metamask/eth-hd-keyring` from `^15.0.1` to `^16.0.0` ([#700](https://github.com/MetaMask/accounts/pull/700))

## [4.0.2]

### Changed

- Mark accounts as non-exportable by setting the `exportable` account option to `false` ([#676](https://github.com/MetaMask/accounts/pull/676))
- Bump `@metamask/keyring-api` from `^24.2.0` to `^24.3.0` ([#674](https://github.com/MetaMask/accounts/pull/674))

## [4.0.1]

### Changed

- Bump `@metamask/keyring-sdk` from `^3.0.0` to `^4.0.0` ([#614](https://github.com/MetaMask/accounts/pull/614), [#664](https://github.com/MetaMask/accounts/pull/664))
- Bump `@metamask/keyring-api` from `^24.0.0` to `^24.2.0` ([#620](https://github.com/MetaMask/accounts/pull/620), [#660](https://github.com/MetaMask/accounts/pull/660))
- Bump `@metamask/eth-sig-util` from `^8.2.0` to `^9.0.0` ([#626](https://github.com/MetaMask/accounts/pull/626))
- Bump `@metamask/eth-hd-keyring` from `^15.0.0` to `^15.0.1` ([#664](https://github.com/MetaMask/accounts/pull/664))

## [4.0.0]

### Changed

- **BREAKING:** Drop support for Node.js v18 and v20; minimum version is now v22 ([#593](https://github.com/MetaMask/accounts/pull/593))
- Bump `@metamask/keyring-api` from `^23.6.0` to `^24.0.0` ([#604](https://github.com/MetaMask/accounts/pull/604), [#611](https://github.com/MetaMask/accounts/pull/611))
- Bump `@metamask/eth-hd-keyring` from `^14.1.2` to `^15.0.0` ([#611](https://github.com/MetaMask/accounts/pull/611))
- Bump `@metamask/keyring-sdk` from `^2.3.0` to `^3.0.0` ([#611](https://github.com/MetaMask/accounts/pull/611))
- Bump `@metamask/keyring-utils` from `^4.0.0` to `^5.0.0` ([#611](https://github.com/MetaMask/accounts/pull/611))

## [3.0.1]

### Changed

- Bump `@metamask/keyring-api` from `^23.1.0` to `^23.6.0` ([#562](https://github.com/MetaMask/accounts/pull/562), [#569](https://github.com/MetaMask/accounts/pull/569), [#583](https://github.com/MetaMask/accounts/pull/583), [#587](https://github.com/MetaMask/accounts/pull/587), [#600](https://github.com/MetaMask/accounts/pull/600))
- Bump `@metamask/keyring-sdk` from `^2.1.1` to `^2.3.0` ([#562](https://github.com/MetaMask/accounts/pull/562), [#600](https://github.com/MetaMask/accounts/pull/600))
- Bump `@metamask/superstruct` from `^3.1.0` to `^3.4.1` ([#580](https://github.com/MetaMask/accounts/pull/580), [#577](https://github.com/MetaMask/accounts/pull/577))
- Bump `@metamask/eth-hd-keyring` from `^14.1.1` to `^14.1.2` ([#600](https://github.com/MetaMask/accounts/pull/600))
- Bump `@metamask/keyring-utils` from `^3.3.1` to `^4.0.0` ([#600](https://github.com/MetaMask/accounts/pull/600))

## [3.0.0]

### Added

- Add `MoneyKeyring` v2 wrapper ([#554](https://github.com/MetaMask/accounts/pull/554))

### Changed

- **BREAKING:** Remove `signTransaction` pass-through; Money accounts do not sign transactions ([#521](https://github.com/MetaMask/accounts/pull/521))
  - Unexport `EvmSigner` type and rename to `MoneySigner`; the type was incorrectly exported and didn't represent a full EVM signer.
- Bump `@metamask/keyring-utils` from `^3.2.0` to `^3.3.1` ([#544](https://github.com/MetaMask/accounts/pull/544), [#546](https://github.com/MetaMask/accounts/pull/546))

## [2.0.4]

### Changed

- Bump `@metamask/keyring-api` from `^23.0.1` to `^23.1.0` ([#538](https://github.com/MetaMask/accounts/pull/538))
- Bump `@metamask/eth-hd-keyring` from `^14.1.0` to `^14.1.1` ([#538](https://github.com/MetaMask/accounts/pull/538))

## [2.0.3]

### Changed

- Bump `@metamask/eth-hd-keyring` from `^14.0.1` to `^14.1.0` ([#535](https://github.com/MetaMask/accounts/pull/535))

## [2.0.2]

### Changed

- Bump `@metamask/eth-hd-keyring` from `^14.0.0` to `^14.0.1` ([#518](https://github.com/MetaMask/accounts/pull/518))
- Bump `@metamask/keyring-api` from `^23.0.0` to `^23.0.1` ([#518](https://github.com/MetaMask/accounts/pull/518))

## [2.0.1]

### Changed

- Bump `@metamask/utils` from `^11.10.0` to `^11.11.0` ([#483](https://github.com/MetaMask/accounts/pull/483))
- Bump `@metamask/eth-hd-keyring` from `^13.1.0` to `^13.1.1` ([#509](https://github.com/MetaMask/accounts/pull/509))
- Bump `@metamask/eth-hd-keyring` from `^13.1.1` to `^14.0.0` ([#515](https://github.com/MetaMask/accounts/pull/515))
- Bump `@metamask/keyring-api` from `^22.0.0` to `^23.0.0` ([#515](https://github.com/MetaMask/accounts/pull/515))

## [2.0.0]

### Added

- Support custom cryptographic functions ([#491](https://github.com/MetaMask/accounts/pull/491))
  - Those functions are forwarded to the inner `HdKeyring`.

### Changed

- **BREAKING:** Replace inheritance with composition; `MoneyKeyring` now wraps an inner `HdKeyring` instead of extending it ([#484](https://github.com/MetaMask/accounts/pull/484), [#492](https://github.com/MetaMask/accounts/pull/492), [#488](https://github.com/MetaMask/accounts/pull/488))
  - Constructor now requires a `MoneyKeyringOptions` object with a `getMnemonic` callback. The `entropySource` is set by `deserialize()` from the serialized state.
  - The inner `HdKeyring` is created on the first signing call (lazily), protected by a mutex to ensure single initialization under concurrency.
  - Serialized state now stores `entropySource` instead of `mnemonic`; the mnemonic is resolved at deserialization time via the callback.
  - Serialized state now stores `account` (the derived address) instead of `numberOfAccounts`; the account is restored directly from state without calling `getMnemonic`.
  - `hdPath` is no longer part of the serialized state; it is always `MONEY_DERIVATION_PATH`.
  - `signMessage`, `getEncryptionPublicKey`, `decryptMessage`, `exportAccount`, and `getAppKeyAddress` are no longer exposed.
  - `removeAccount()` has been removed; accounts are permanent once added.
  - `getAccounts()` is now a cheap synchronous-like read that never triggers `getMnemonic`.
  - New exports: `GetMnemonicCallback`, `MoneyKeyringOptions` types.
  - New dependency: `@metamask/keyring-utils` (for `Keyring` interface).
  - New dependency: `async-mutex`.

## [1.0.0] - 2026-04-01 [DEPRECATED]

### Added

- Add initial implementation of `MoneyKeyring` ([#472](https://github.com/MetaMask/accounts/pull/472), [#474](https://github.com/MetaMask/accounts/pull/474))
  - Extends `HdKeyring` from `@metamask/eth-hd-keyring`.
  - Uses keyring type `"Money Keyring"`.
  - Uses derivation path `"m/44'/4392018'/0'/0"`.
  - Enforces that at most one Money account can exist.

[Unreleased]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-keyring@5.0.3...HEAD
[5.0.3]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-keyring@5.0.2...@metamask/eth-money-keyring@5.0.3
[5.0.2]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-keyring@5.0.1...@metamask/eth-money-keyring@5.0.2
[5.0.1]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-keyring@5.0.0...@metamask/eth-money-keyring@5.0.1
[5.0.0]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-keyring@4.0.2...@metamask/eth-money-keyring@5.0.0
[4.0.2]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-keyring@4.0.1...@metamask/eth-money-keyring@4.0.2
[4.0.1]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-keyring@4.0.0...@metamask/eth-money-keyring@4.0.1
[4.0.0]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-keyring@3.0.1...@metamask/eth-money-keyring@4.0.0
[3.0.1]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-keyring@3.0.0...@metamask/eth-money-keyring@3.0.1
[3.0.0]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-keyring@2.0.4...@metamask/eth-money-keyring@3.0.0
[2.0.4]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-keyring@2.0.3...@metamask/eth-money-keyring@2.0.4
[2.0.3]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-keyring@2.0.2...@metamask/eth-money-keyring@2.0.3
[2.0.2]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-keyring@2.0.1...@metamask/eth-money-keyring@2.0.2
[2.0.1]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-keyring@2.0.0...@metamask/eth-money-keyring@2.0.1
[2.0.0]: https://github.com/MetaMask/accounts/compare/@metamask/eth-money-keyring@1.0.0...@metamask/eth-money-keyring@2.0.0
[1.0.0]: https://github.com/MetaMask/accounts/releases/tag/@metamask/eth-money-keyring@1.0.0
