# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Initial release of `@metamask/speculos-up` ([#560](https://github.com/MetaMask/accounts/pull/560))
  - Install and manage the pre-built Speculos Ledger emulator binaries bundled with the package; nothing is downloaded at runtime.
  - `install()` — verifies, extracts, caches, and symlinks the bundled speculos binary.
  - `getSpeculosBinaryPath()` — resolves the path to the managed binary.
  - `isSpeculosInstalled()` — checks if the managed binary exists.
  - `cleanCache()` — removes cached installations.
  - tar.gz extraction with SHA-256 checksum verification.
  - CLI entry point `mm-speculos-up`.
  - Add pre-packaged speculos binaries (linux-amd64 + linux-arm64) to avoid runtime downloads.
  - `verifyBundledChecksum()` — verify a bundled archive against `bundled/checksums.json`.
  - Honor `XDG_CACHE_HOME` (when absolute) when computing the default cache directory.

### Changed

- Bump the bundled Speculos binary from `0.25.13` to `0.27.8` and update the build scripts, CI workflow, and docs to match ([#560](https://github.com/MetaMask/accounts/pull/560))
  - The release builds now start `speculos.main` through a launcher script (0.27 moved imports into `speculos/__init__.py`), bundle `backports.tarfile` for `pkg_resources`, and smoke-test the binary with `--help`.
  - The `@metamask/hw-emulator` Docker image stays pinned to `0.25.13`, the newest tag published at `ghcr.io/ledgerhq/speculos`.

- **Breaking:** Remove runtime downloads: `install()` replaces `downloadAndInstall()`, installs only from the bundled archives, and fails closed when an archive is missing or fails checksum verification ([#560](https://github.com/MetaMask/accounts/pull/560))
  - The `version` and `repo` options are removed; the Speculos version is the hardcoded `SPECULOS_VERSION` export.
- **Breaking:** `normalizeSystemArchitecture()` now throws for unsupported architectures (such as `arm`/`armv7l`/`ia32`) instead of falling back to `amd64` ([#560](https://github.com/MetaMask/accounts/pull/560))
- **Breaking:** `cleanCache()` only deletes the default cache directory or paths inside it, and throws for anything else ([#560](https://github.com/MetaMask/accounts/pull/560))

### Fixed

- Fix bundled archive checksum verification failing open on unreadable or malformed `checksums.json` and on missing checksum entries; verification now fails closed ([#560](https://github.com/MetaMask/accounts/pull/560))
- Fix empty cache directories being treated as valid installations, which returned paths to a non-existent binary ([#560](https://github.com/MetaMask/accounts/pull/560))
- Harden tar extraction: reject symlink, hardlink, and other non-regular entries, treat tar warnings as errors (`strict` mode), and abort archives whose decompressed size exceeds 1 GiB ([#560](https://github.com/MetaMask/accounts/pull/560))
- Pin `pyinstaller` in the release build scripts for reproducible, verifiable builds ([#560](https://github.com/MetaMask/accounts/pull/560))
- Fix package-directory resolution so bundled archives and checksum verification work in the published build, and support Node versions without `Dirent.parentPath` ([#560](https://github.com/MetaMask/accounts/pull/560))
  - Resolve `package.json` instead of the extensionless `./utils` specifier, which never resolved against the `.cjs`/`.mjs`-only `dist/` output, causing `install()` to throw "Unable to resolve the speculos-up package directory" in both the CJS and ESM builds.
  - Fall back to `sourceDir` in `installBinaries()` when `Dirent.parentPath` is unavailable (Node versions before 18.20/20.12).

[Unreleased]: https://github.com/MetaMask/accounts/
