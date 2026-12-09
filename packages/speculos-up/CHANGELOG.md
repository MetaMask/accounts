# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Add reproducible Speculos v0.27.8 PyInstaller build scripts and GitHub Actions workflow ([#735](https://github.com/MetaMask/accounts/pull/735))
- Add bundled-only `install()`, path-restricted `cleanCache()`, `mm-speculos-up` CLI, built-artifact resolution tests, and full README documentation ([#733](https://github.com/MetaMask/accounts/pull/733))
- Add hardened `tar.gz` extraction (`extractFromLocal`), `verifyBundledChecksum`, `checkAndExtractLocalBinaries`, `installBinaries`, and cache lookup helpers ([#732](https://github.com/MetaMask/accounts/pull/732))
- Bundle pre-built Speculos v0.27.8 Linux (`amd64` and `arm64`) archives and SHA-256 `bundled/checksums.json` ([#731](https://github.com/MetaMask/accounts/pull/731))
- Scaffold `@metamask/speculos-up` package with hardcoded Speculos v0.27.8 types, cache-path resolution, and fail-closed SHA-256 checksum utilities ([#730](https://github.com/MetaMask/accounts/pull/730))

[Unreleased]: https://github.com/MetaMask/accounts/
