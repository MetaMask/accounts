# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Initial release of `@metamask/speculos-up` ([#560](https://github.com/MetaMask/accounts/pull/560))
  - Download and manage pre-built Speculos Ledger emulator binaries from GitHub releases
  - `downloadAndInstall()` — downloads, caches, and symlinks the speculos binary
  - `getSpeculosBinaryPath()` — resolves the path to the managed binary
  - `isSpeculosInstalled()` — checks if the managed binary exists
  - `cleanCache()` — removes cached installations
  - HTTP streaming download with redirect support
  - tar.gz extraction with optional SHA-256 checksum verification
  - CLI entry point `mm-speculos-up`
  - Add pre-packaged speculos binaries (linux-amd64 + linux-arm64) to avoid runtime downloads
  - `verifyBundledChecksum()` — verify a bundled archive against `bundled/checksums.json`
  - Honor `XDG_CACHE_HOME` (when absolute) when computing the default cache directory

### Changed

- Bump the bundled Speculos binary from `0.25.13` to `0.27.8` and update the build scripts, CI workflow, and docs to match ([#560](https://github.com/MetaMask/accounts/pull/560))
  - The release builds now start `speculos.main` through a launcher script (0.27 moved imports into `speculos/__init__.py`), bundle `backports.tarfile` for `pkg_resources`, and smoke-test the binary with `--help`.
  - The `@metamask/hw-emulator` Docker image stays pinned to `0.25.13`, the newest tag published at `ghcr.io/ledgerhq/speculos`.

- **Breaking:** Remote downloads now require HTTPS and enforce SHA-256 verification against `bundled/checksums.json`; downloads fail closed on checksum mismatch or a missing checksum entry ([#560](https://github.com/MetaMask/accounts/pull/560))
  - `checkAndDownloadBinaries()` now takes a `packageDir` argument instead of optional per-binary checksums, downloads the archive to a temporary file, verifies its checksum, and only then extracts it
  - `http:` URLs and redirects that downgrade to `http:` are rejected
  - Installing a version that has no entry in `checksums.json` now fails instead of downloading an unverified archive
- **Breaking:** `normalizeSystemArchitecture()` now throws for unsupported architectures (such as `arm`/`armv7l`/`ia32`) instead of falling back to `amd64` ([#560](https://github.com/MetaMask/accounts/pull/560))
- **Breaking:** `cleanCache()` only deletes the default cache directory or paths inside it, and throws for anything else ([#560](https://github.com/MetaMask/accounts/pull/560))

### Fixed

- Fix bundled archive checksum verification failing open on unreadable or malformed `checksums.json` and on missing checksum entries; verification now fails closed ([#560](https://github.com/MetaMask/accounts/pull/560))
- Fix empty cache directories being treated as valid installations, which returned paths to a non-existent binary ([#560](https://github.com/MetaMask/accounts/pull/560))
- Harden tar extraction: reject symlink, hardlink, and other non-regular entries, treat tar warnings as errors (`strict` mode), and abort archives whose decompressed size exceeds 1 GiB ([#560](https://github.com/MetaMask/accounts/pull/560))
- Pin `pyinstaller` in the release build scripts for reproducible, verifiable builds ([#560](https://github.com/MetaMask/accounts/pull/560))
- Fix package-directory resolution so bundled archives and checksum verification work in the published build, and support Node versions without `Dirent.parentPath` ([#560](https://github.com/MetaMask/accounts/pull/560))
  - Resolve `package.json` instead of the extensionless `./utils` specifier, which never resolved against the `.cjs`/`.mjs`-only `dist/` output, causing `downloadAndInstall()` to throw "Unable to resolve the speculos-up package directory" in both the CJS and ESM builds.
  - Fall back to `sourceDir` in `installBinaries()` when `Dirent.parentPath` is unavailable (Node versions before 18.20/20.12).

[Unreleased]: https://github.com/MetaMask/accounts/
