# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Add complete `@metamask/hw-emulator` and QR emulator README documentation and group barrel exports in `src/index.ts` ([#761](https://github.com/MetaMask/accounts/pull/761))
- Add `TrezorEmulator` orchestrator (`EmulatorType.Trezor`) and wire final `createEmulator` overloads and factory tests ([#760](https://github.com/MetaMask/accounts/pull/760))
- Add Trezor `sidecar-manager` static Connect asset server and origin-form-validated CORS proxy with 10 MB body cap and path-traversal protection ([#759](https://github.com/MetaMask/accounts/pull/759))
- Add `TrezorControllerClient` WebSocket client (with leak-free pending-request cleanup) and `TrezorDeviceInteraction` screen automation ([#758](https://github.com/MetaMask/accounts/pull/758))
- Add Trezor emulator model profiles, constants, Docker Compose manager, and HTML Connect-src injection helper ([#757](https://github.com/MetaMask/accounts/pull/757))
- Add `QrEmulator` orchestrator implementing `HardwareWalletEmulator` (`EmulatorType.Qr`) with targeted request-id rejection and `@metamask/eth-qr-keyring` integration tests ([#756](https://github.com/MetaMask/accounts/pull/756))
- Add animated QR Y4M video renderer (`renderUrToY4m`) with EPIPE handling and partial-output cleanup ([#755](https://github.com/MetaMask/accounts/pull/755))
- Add QR PNG renderer (`renderQrPng`) and CRC-validated PNG screenshot decoder (`decodeQrImage`, `decodeQrScreenshots`) ([#754](https://github.com/MetaMask/accounts/pull/754))
- Add QR ECDSA signer (`signRequest`, `decodeSignRequest`, `derivePrivateKey`) supporting legacy/typed transactions, personal messages, and EIP-712 typed data ([#753](https://github.com/MetaMask/accounts/pull/753))
- Add QR account UR synthesis (`synthesizeAccountUR`, `buildCryptoAccountUR`, `buildCryptoHDKeyUR`) and `@qntx/ur` BC-UR fountain encoder/decoder ([#752](https://github.com/MetaMask/accounts/pull/752))
- Add QR emulator constants (deterministic seed/derivation paths) and CBOR/UR registry builders (`parseXfp`, `createCryptoHDKey`, `createCryptoAccount`) ([#751](https://github.com/MetaMask/accounts/pull/751))
- Add `SpeculosBleRunner` TypeScript wrapper (supporting `SPECULOS_BLE_PACKAGE_DIR`, `SPECULOS_BLE_VENV_DIR`, and `onLog` callback), `scripts/start-android.sh`, and container cleanup script tests ([#750](https://github.com/MetaMask/accounts/pull/750))
- Add Python `VirtualLedgerDevice` (idempotent `stop()`), `speculos-ble` CLI entry point, `Dockerfile`, and opt-in Android integration tests ([#749](https://github.com/MetaMask/accounts/pull/749))
- Add Python BLE REST control API with input validation and 504 signing auto-approval timeout handling ([#748](https://github.com/MetaMask/accounts/pull/748))
- Add Python Ledger BLE GATT server with MTU negotiation, framing dispatch, and in-flight reset cancellation ([#747](https://github.com/MetaMask/accounts/pull/747))
- Add Python Speculos TCP/HTTP client (with 64 KB response cap) and atomic error-injecting APDU bridge ([#746](https://github.com/MetaMask/accounts/pull/746))
- Scaffold Python `speculos-ble` package (`pyproject.toml`, `scripts/setup-python.sh`) with BLE types, button validation, and Ledger BLE APDU fragmentation/reassembly ([#745](https://github.com/MetaMask/accounts/pull/745))
- Add `Speculos` Ledger emulator orchestrator, `createEmulator` factory, optional `@metamask/speculos-up` peer dependency, and bundled Ethereum ELF/NVRAM binaries ([#744](https://github.com/MetaMask/accounts/pull/744))
- Add Speculos `DockerManager` with per-instance container names, health-check teardown, and pinned `docker-compose.yml` ([#743](https://github.com/MetaMask/accounts/pull/743))
- Add native Speculos `ProcessManager` with NVRAM `cwd` support and idempotent concurrent `stop()` ([#742](https://github.com/MetaMask/accounts/pull/742))
- Add `ApduBridge` RLP transaction payload length parsing, per-connection multi-chunk signing progress tracking, signing mutex serialization, and signing-approval waiter helpers ([#741](https://github.com/MetaMask/accounts/pull/741))
- Add `ApduBridge` WebSocket server, HID APDU relay, error-response injection, and blind-signing flag patching ([#740](https://github.com/MetaMask/accounts/pull/740))
- Add `SpeculosClient` HTTP REST endpoints (buttons, touch gestures, screenshots, events, automation, app config) and `NanoInteraction` / `TouchInteraction` device automation ([#739](https://github.com/MetaMask/accounts/pull/739))
- Add `SpeculosClient` TCP APDU socket transport with connect timeouts, serialized exchange mutex, stale-response recovery, and retry helpers ([#738](https://github.com/MetaMask/accounts/pull/738))
- Add shared async utilities (`delay`, `getErrorMessage`, `createAsyncMutex`), Ledger retry/backoff resilience helpers, HID APDU framing, and browser WebHID mock script generator ([#737](https://github.com/MetaMask/accounts/pull/737))
- Scaffold `@metamask/hw-emulator` package with shared emulator types, async utilities, and Ledger device constants ([#736](https://github.com/MetaMask/accounts/pull/736))

[Unreleased]: https://github.com/MetaMask/accounts/
