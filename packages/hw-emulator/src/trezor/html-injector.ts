import { TREZOR_CONNECT_SRC } from './constants';

/**
 * Builds the `<script>` body that sets `window.__TREZOR_CONNECT_SRC` before the
 * `@trezor/connect-web` bundle runs (the Trezor analogue of Ledger's
 * offscreen-HTML patch, gated by `TREZOR_E2E=1`).
 *
 * Usage: inject into `dist/offscreen.html` before `</head>`.
 *
 * @returns The JavaScript source snippet to inject.
 */
export function getTrezorConnectSrcInjectionScript(): string {
  return `window.__TREZOR_CONNECT_SRC = '${TREZOR_CONNECT_SRC}';`;
}
