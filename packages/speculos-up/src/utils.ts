// eslint-disable-next-line import-x/no-nodejs-modules
import { execFileSync } from 'node:child_process';
// eslint-disable-next-line import-x/no-nodejs-modules
import { createHash } from 'node:crypto';
// eslint-disable-next-line import-x/no-nodejs-modules
import { existsSync } from 'node:fs';
// eslint-disable-next-line import-x/no-nodejs-modules
import { readFile } from 'node:fs/promises';
// eslint-disable-next-line import-x/no-nodejs-modules
import { arch, homedir } from 'node:os';
// eslint-disable-next-line import-x/no-nodejs-modules
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

import { Architecture } from './types';
import type { Platform } from './types';

export const BINARY_NAME = 'speculos';
export const DEFAULT_VERSION = '0.27.8';
export const DEFAULT_REPO = 'MetaMask/accounts';

const CLEANUP_MAX_RETRIES = 3;

// Best-effort removal of temp and download artifacts.
export const RM_OPTIONS = {
  recursive: true,
  force: true,
  maxRetries: CLEANUP_MAX_RETRIES,
};

const AMD64_ARCHITECTURES = new Set(['x64', 'amd64']);
const ARM64_ARCHITECTURES = new Set(['arm64', 'aarch64']);

// No-op, for cleanup failures that must not mask the real error.
export const noop = (): undefined => undefined;

// Only 64-bit x64/amd64 and arm64/aarch64 have published Speculos binaries.
export function normalizeSystemArchitecture(
  architecture: string = arch(),
): Architecture {
  if (AMD64_ARCHITECTURES.has(architecture)) {
    return Architecture.Amd64;
  }
  if (ARM64_ARCHITECTURES.has(architecture)) {
    return Architecture.Arm64;
  }
  throw new Error(
    `Unsupported system architecture "${architecture}". Supported architectures are x64/amd64 and arm64/aarch64.`,
  );
}

// Default cache directory, honoring an absolute `XDG_CACHE_HOME`.
export function getDefaultCacheDir(): string {
  // eslint-disable-next-line no-restricted-globals
  const envCacheDir = process.env.XDG_CACHE_HOME;
  const cacheBase =
    envCacheDir && isAbsolute(envCacheDir)
      ? envCacheDir
      : join(homedir(), '.cache');
  return join(cacheBase, 'metamask', 'speculos-up');
}

export function say(message: string): void {
  console.log(`[speculos-up] ${message}`);
}

// Read `--version` from a speculos binary, with a single trailing newline stripped.
export function getVersion(binPath: string): string {
  try {
    const output = execFileSync(binPath, ['--version'], {
      encoding: 'utf8',
    });
    return output.endsWith('\n') ? output.slice(0, -1) : output;
  } catch (error: unknown) {
    const versionError = `Failed to get version for ${binPath}`;
    if (error instanceof Error) {
      error.message = `${versionError}\n\n${error.message}`;
      throw error;
    }
    throw new Error(`${versionError}: ${String(error)}`);
  }
}

export function isCodedError(
  error: unknown,
): error is Error & { code: string } {
  return (
    error instanceof Error && 'code' in error && typeof error.code === 'string'
  );
}

export function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// Release archive filename for a version/platform/arch.
export function getArchiveName(
  version: string,
  platform: Platform,
  targetArch: string,
): string {
  return `speculos-v${version}-${String(platform)}-${targetArch}.tar.gz`;
}

export function getBinaryArchiveUrl(
  repo: string,
  version: string,
  platform: Platform,
  targetArch: string,
): string {
  return `https://github.com/${repo}/releases/download/speculos-v${version}/${getArchiveName(version, platform, targetArch)}`;
}

export function getBinaryPath(installDir: string): string {
  return join(installDir, BINARY_NAME);
}

export function isInstalled(installDir: string): boolean {
  return existsSync(getBinaryPath(installDir));
}

// Path to a bundled archive, or `null` if the package does not ship one.
export function getBundledArchivePath(
  version: string,
  platform: Platform,
  targetArch: string,
  packageDir: string,
): string | null {
  const archivePath = join(
    packageDir,
    'bundled',
    getArchiveName(version, platform, targetArch),
  );
  return existsSync(archivePath) ? archivePath : null;
}

export async function computeFileSha256(filePath: string): Promise<string> {
  const fileBuffer = await readFile(filePath);
  return createHash('sha256').update(fileBuffer).digest('hex');
}

// A checksums file must be a JSON object mapping archive filenames to non-empty
// checksum strings; anything else throws so callers fail closed.
export async function loadChecksumsFile(
  checksumsPath: string,
): Promise<Record<string, string>> {
  let contents: string;
  try {
    contents = await readFile(checksumsPath, 'utf8');
  } catch (error) {
    throw new Error(
      `Unable to read checksums file "${checksumsPath}": ${getErrorMessage(error)}`,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(contents);
  } catch (error) {
    throw new Error(
      `Checksums file "${checksumsPath}" is not valid JSON: ${getErrorMessage(error)}`,
    );
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(
      `Checksums file "${checksumsPath}" must contain a JSON object mapping archive filenames to SHA-256 checksums.`,
    );
  }

  const checksums: Record<string, string> = {};
  for (const [fileName, checksum] of Object.entries(parsed)) {
    if (typeof checksum !== 'string' || checksum.length === 0) {
      throw new Error(
        `Checksums file "${checksumsPath}" has an invalid checksum for "${fileName}": expected a non-empty string.`,
      );
    }
    checksums[fileName] = checksum;
  }
  return checksums;
}

// Throws when the file is unreadable or malformed, or the archive has no
// entry, so an unverified archive is never installed.
export async function getRequiredChecksum(
  checksumsPath: string,
  fileName: string,
): Promise<string> {
  const checksums = await loadChecksumsFile(checksumsPath);
  const expected = checksums[fileName];
  if (expected === undefined) {
    throw new Error(
      `No checksum recorded for "${fileName}" in "${checksumsPath}"; refusing to install an unverified archive.`,
    );
  }
  return expected;
}

// Check whether a path is the root itself or nested inside it.
export function isPathWithin(rootPath: string, candidatePath: string): boolean {
  const relativePath = relative(resolve(rootPath), resolve(candidatePath));
  if (relativePath === '') {
    return true;
  }
  return (
    relativePath !== '..' &&
    !relativePath.startsWith(`..${sep}`) &&
    !isAbsolute(relativePath)
  );
}
