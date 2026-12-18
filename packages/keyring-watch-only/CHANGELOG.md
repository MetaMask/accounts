# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Add `deleteAccounts` implementation to `WatchOnlyKeyring` ([#779](https://github.com/MetaMask/accounts/pull/779))

## [0.1.3]

### Changed

- Bump `@metamask/utils` from `^11.11.0` to `^12.1.0` ([#773](https://github.com/MetaMask/accounts/pull/773))
- Import the moved helpers from `@metamask/byte-utils` and `@metamask/type-utils` instead of `@metamask/utils` ([#774](https://github.com/MetaMask/accounts/pull/774))
- Bump `@metamask/keyring-api` from `^24.4.1` to `^24.4.2` ([#777](https://github.com/MetaMask/accounts/pull/777))
- Bump `@metamask/keyring-sdk` from `^5.0.0` to `^5.0.1` ([#777](https://github.com/MetaMask/accounts/pull/777))
- Bump `@metamask/keyring-utils` from `^6.0.0` to `^6.0.1` ([#777](https://github.com/MetaMask/accounts/pull/777))

## [0.1.2]

### Changed

- Bump `@metamask/keyring-api` from `^24.2.0` to `^24.4.1` ([#674](https://github.com/MetaMask/accounts/pull/674), [#763](https://github.com/MetaMask/accounts/pull/763), [#766](https://github.com/MetaMask/accounts/pull/766))
- Bump `@metamask/keyring-sdk` from `^4.0.0` to `^5.0.0` ([#686](https://github.com/MetaMask/accounts/pull/686), [#694](https://github.com/MetaMask/accounts/pull/694), [#700](https://github.com/MetaMask/accounts/pull/700), [#720](https://github.com/MetaMask/accounts/pull/720), [#763](https://github.com/MetaMask/accounts/pull/763), [#766](https://github.com/MetaMask/accounts/pull/766))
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

[Unreleased]: https://github.com/MetaMask/accounts/compare/@metamask/watch-only-keyring@0.1.3...HEAD
[0.1.3]: https://github.com/MetaMask/accounts/compare/@metamask/watch-only-keyring@0.1.2...@metamask/watch-only-keyring@0.1.3
[0.1.2]: https://github.com/MetaMask/accounts/compare/@metamask/watch-only-keyring@0.1.1...@metamask/watch-only-keyring@0.1.2
[0.1.1]: https://github.com/MetaMask/accounts/compare/@metamask/watch-only-keyring@0.1.0...@metamask/watch-only-keyring@0.1.1
[0.1.0]: https://github.com/MetaMask/accounts/releases/tag/@metamask/watch-only-keyring@0.1.0
