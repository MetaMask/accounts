# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.0]

### Uncategorized

- chore: bump `eth-sig-util` to `^10.0.0` ([#696](https://github.com/MetaMask/accounts/pull/696))
- chore: bump TypeScript to 5.8 ([#697](https://github.com/MetaMask/accounts/pull/697))
- chore: bump `allow-scripts` ([#698](https://github.com/MetaMask/accounts/pull/698))
- ci: re-align preview-builds with core monorepo ([#665](https://github.com/MetaMask/accounts/pull/665))

### Changed

- Bump `@metamask/keyring-api` from `^24.2.0` to `^24.4.0` ([#674](https://github.com/MetaMask/accounts/pull/674), [#763](https://github.com/MetaMask/accounts/pull/763))
- Bump `@metamask/keyring-sdk` from `^4.0.0` to `^4.3.1` ([#686](https://github.com/MetaMask/accounts/pull/686), [#694](https://github.com/MetaMask/accounts/pull/694), [#700](https://github.com/MetaMask/accounts/pull/700), [#720](https://github.com/MetaMask/accounts/pull/720), [#763](https://github.com/MetaMask/accounts/pull/763))
- Bump `@metamask/keyring-api` from `^24.4.0` to `^24.4.1` ([#766](https://github.com/MetaMask/accounts/pull/766))
- Bump `@metamask/keyring-sdk` from `^4.3.1` to `^5.0.0` ([#766](https://github.com/MetaMask/accounts/pull/766))
- Bump `@metamask/keyring-utils` from `^5.0.0` to `^6.0.0` ([#766](https://github.com/MetaMask/accounts/pull/766))

## [0.1.1]

### Changed

- Bump `@metamask/keyring-sdk` from `^3.1.0` to `^4.0.0` ([#664](https://github.com/MetaMask/accounts/pull/664))

## [0.1.0]

### Added

- Initial release of `@metamask/watch-only-keyring` ([#644](https://github.com/MetaMask/accounts/pull/644), [#656](https://github.com/MetaMask/accounts/pull/656), [#657](https://github.com/MetaMask/accounts/pull/657))
  - A watch-only v2 `Keyring` that holds accounts imported by address, without any signing capability.
  - Supports creating accounts via the `address:import` option, with an optional `accountType` (defaulting to `eip155:eoa`) and optional `scopes` (defaulting to the keyring's scopes, since the scope cannot always be detected from the address alone).
  - Includes `WatchOnlyKeyringV1Adapter`, which adapts the keyring to the legacy v1 keyring API for `KeyringController` compatibility, adding address-based account removal.
  - Includes synchronous `lookupAccount` and `lookupByAddress` methods for `AccountsController` integration.

### Changed

- Bump `@metamask/keyring-api` from `^24.1.0` to `^24.2.0` ([#660](https://github.com/MetaMask/accounts/pull/660))

[Unreleased]: https://github.com/MetaMask/accounts/compare/@metamask/watch-only-keyring@0.2.0...HEAD
[0.2.0]: https://github.com/MetaMask/accounts/compare/@metamask/watch-only-keyring@0.1.1...@metamask/watch-only-keyring@0.2.0
[0.1.1]: https://github.com/MetaMask/accounts/compare/@metamask/watch-only-keyring@0.1.0...@metamask/watch-only-keyring@0.1.1
[0.1.0]: https://github.com/MetaMask/accounts/releases/tag/@metamask/watch-only-keyring@0.1.0
