# `@metamask/speculos-up`

Install and manage pre-built bundled [Speculos](https://github.com/LedgerHQ/speculos) Ledger emulator binaries.

Its only runtime dependency is [`tar`](https://www.npmjs.com/package/tar). No network downloads happen at runtime — this package ships pre-built standalone Linux binaries for a hardcoded Speculos version (`0.27.8`) that maintainers update manually.

## Installation

```bash
yarn add @metamask/speculos-up
```

or

```bash
npm install @metamask/speculos-up
```

## Overview

Speculos is a Python-based Ledger device emulator. This package ships pre-built standalone Speculos binaries (produced by PyInstaller on Linux) inside `bundled/`, verifies their SHA-256 checksums against `bundled/checksums.json`, extracts them into a local cache, and exposes a small API for resolving the binary path at runtime.

This avoids requiring developers to install Python, set up a virtual environment, or download binaries over the network during tests.

## Usage

### CLI

```bash
# Verify, extract, and symlink the bundled Speculos binary
yarn mm-speculos-up

# The binary is available at node_modules/.bin/speculos
```

### Programmatic

```typescript
import { getSpeculosBinaryPath, install } from '@metamask/speculos-up';

// Check if already installed
const binaryPath = getSpeculosBinaryPath();

// Or extract and install from the bundled archive
await install();
```

### With `@metamask/hw-emulator`

`hw-emulator` automatically resolves the managed binary via an optional peer dependency:

```typescript
import { createEmulator, EmulatorType } from '@metamask/hw-emulator';

const emulator = createEmulator(EmulatorType.Ledger, {
  device: 'flex',
  mode: 'native',
  // No `binary` option needed — uses speculos-up's managed binary
});

await emulator.start();
```

## API

### `install(options?)`

Verify, extract, cache, and symlink the bundled Speculos binary (hardcoded to `SPECULOS_VERSION`).

Binaries are extracted into `<cacheDir>/speculos-<SPECULOS_VERSION>-<platform>-<arch>` — the same directory that `getSpeculosBinaryPath()` and `isSpeculosInstalled()` check — and symlinked into `node_modules/.bin`. Fails closed when the bundled archive is missing or its SHA-256 checksum does not match `bundled/checksums.json`. Throws for unsupported system architectures.

### `getSpeculosBinaryPath(options?)`

Returns the absolute path to the managed binary, or `null` if not installed.

### `isSpeculosInstalled(options?)`

Returns `true` if the managed binary exists on disk.

### `verifyBundledChecksum(archivePath, packageDir)`

Verifies an archive's SHA-256 checksum against a package's `bundled/checksums.json`. Returns `true`/`false` on checksum match/mismatch, and throws when the checksums file is unreadable or malformed or has no entry for the archive (fail closed).

### `cleanCache(options?)`

Removes cached installations. Only the default cache directory itself or paths inside it can be deleted; anything else throws. The default cache directory is `$XDG_CACHE_HOME/metamask/speculos-up` when `XDG_CACHE_HOME` is set to an absolute path, and `~/.cache/metamask/speculos-up` otherwise.

### `SpeculosupOptions`

| Option     | Type           | Default                         | Description                        |
| ---------- | -------------- | ------------------------------- | ---------------------------------- |
| `cacheDir` | string         | `~/.cache/metamask/speculos-up` | Custom cache directory.            |
| `platform` | `Platform`     | `Platform.Linux`                | Target platform.                   |
| `arch`     | `Architecture` | Auto-detected                   | Target architecture (amd64/arm64). |

## Requirements

- **Linux** — native binary (pre-built via PyInstaller)
- **macOS / Windows** — use Docker mode via `@metamask/hw-emulator` instead

## Updating the bundled Speculos version (maintainers)

Release archives are **Linux ELF** binaries (`speculos-v<version>-linux-<arch>.tar.gz`). To bump the hardcoded Speculos version manually:

```bash
cd packages/speculos-up

# Build both linux-amd64 and linux-arm64 via Docker
./scripts/build-speculos-docker.sh <version>
```

1. Copy the generated archives from `packages/speculos-up/dist-build/` into `packages/speculos-up/bundled/` and remove the old archives.
2. Update `packages/speculos-up/bundled/checksums.json` with their SHA-256 digests (`shasum -a 256 bundled/*.tar.gz`).
3. Update `SPECULOS_VERSION` in `packages/speculos-up/src/utils.ts` (and the tests/docs referencing it).

## Contributing

This package is part of a monorepo. Instructions for contributing can be found in the [monorepo README](https://github.com/MetaMask/accounts#readme).
