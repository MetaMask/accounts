// eslint-disable-next-line import-x/no-nodejs-modules
import type { Dir } from 'node:fs';
// eslint-disable-next-line import-x/no-nodejs-modules
import {
  copyFile,
  mkdir,
  opendir,
  rm,
  symlink,
  unlink,
} from 'node:fs/promises';
// eslint-disable-next-line import-x/no-nodejs-modules
import { basename, dirname, join, relative } from 'node:path';

import { extractFromLocal } from './extract';
import type { SpeculosupOptions } from './types';
import { Platform } from './types';
import {
  computeFileSha256,
  getBinaryPath,
  getBundledArchivePath,
  getDefaultCacheDir,
  getRequiredChecksum,
  isCodedError,
  isInstalled,
  isPathWithin,
  noop,
  normalizeSystemArchitecture,
  RM_OPTIONS,
  say,
  SPECULOS_VERSION,
} from './utils';

export { Architecture, Platform, type SpeculosupOptions } from './types';
export { SPECULOS_VERSION } from './utils';

let cachedPackageDir: string | undefined;

// `../package.json` keeps the same name in both the CJS and ESM builds, so
// this resolves in either artifact.
function resolvePackageDir(): string | undefined {
  if (cachedPackageDir) {
    return cachedPackageDir;
  }
  try {
    // eslint-disable-next-line no-restricted-globals
    const manifestPath = require.resolve('../package.json');
    cachedPackageDir = dirname(manifestPath);
    return cachedPackageDir;
  } catch {
    return undefined;
  }
}

function getChecksumsPath(packageDir: string): string {
  return join(packageDir, 'bundled', 'checksums.json');
}

function resolveOptions(
  options: SpeculosupOptions,
): Required<SpeculosupOptions> {
  return {
    cacheDir: options.cacheDir ?? getDefaultCacheDir(),
    platform: options.platform ?? Platform.Linux,
    arch: options.arch ?? normalizeSystemArchitecture(),
  };
}

/**
 * Verify the SHA-256 checksum of a bundled archive against checksums.json.
 * Fails closed: unreadable, malformed, or missing entries throw.
 *
 * @param archivePath - The path to the archive file.
 * @param packageDir - The package root directory.
 * @returns True if the checksum matches, false if it does not.
 */
export async function verifyBundledChecksum(
  archivePath: string,
  packageDir: string,
): Promise<boolean> {
  const checksumsPath = getChecksumsPath(packageDir);
  const archiveName = basename(archivePath);
  const expected = await getRequiredChecksum(checksumsPath, archiveName);
  const actual = await computeFileSha256(archivePath);
  if (actual !== expected) {
    say(`checksum mismatch: expected ${expected}, got ${actual}`);
    return false;
  }
  say('bundled archive checksum verified');
  return true;
}

/**
 * Resolve the installation directory for the bundled Speculos version and
 * target architecture.
 *
 * @param options - Installation options.
 * @returns The cache path for this version+arch.
 */
export function getInstallDir(options: SpeculosupOptions = {}): string {
  const { cacheDir, platform, arch } = resolveOptions(options);
  return join(
    cacheDir,
    `speculos-${SPECULOS_VERSION}-${String(platform)}-${arch}`,
  );
}

/**
 * Get the path to the installed speculos binary.
 *
 * @param options - Installation options.
 * @returns The absolute path to the speculos binary, or `null` if not installed.
 */
export function getSpeculosBinaryPath(
  options: SpeculosupOptions = {},
): string | null {
  const installDir = getInstallDir(options);
  if (!isInstalled(installDir)) {
    return null;
  }
  return getBinaryPath(installDir);
}

/**
 * Check if speculos is installed.
 *
 * @param options - Installation options.
 * @returns True if the managed binary exists.
 */
export function isSpeculosInstalled(options: SpeculosupOptions = {}): boolean {
  return isInstalled(getInstallDir(options));
}

// Return the cache dir if populated, otherwise run `populate` first.
async function ensureCached(
  cachePath: string,
  populate: () => Promise<void>,
): Promise<Dir> {
  say('checking cache');
  if (isInstalled(cachePath)) {
    say('found binaries in cache');
    return opendir(cachePath);
  }

  say('binaries not in cache');
  await populate();
  return opendir(cachePath);
}

/**
 * Extract from a local archive on a cache miss. The cache only counts as valid
 * when the binary file itself exists.
 *
 * @param archivePath - The absolute path to the local tar.gz archive.
 * @param cachePath - The cache directory.
 * @returns A directory handle for the cached binaries.
 */
export async function checkAndExtractLocalBinaries(
  archivePath: string,
  cachePath: string,
): Promise<Dir> {
  return ensureCached(cachePath, async () => {
    say('extracting from bundled archive');
    await extractFromLocal(archivePath, cachePath);
  });
}

/**
 * Install the extracted binaries by symlinking them (or copying when symlinks
 * are unavailable) into `binDir`.
 *
 * @param extractedBinaries - The directory containing the binaries.
 * @param binDir - The target directory for installation.
 * @param sourceDir - The directory the binaries were extracted into.
 */
export async function installBinaries(
  extractedBinaries: Dir,
  binDir: string,
  sourceDir: string,
): Promise<void> {
  // Entries are resolved against `sourceDir`, not `Dirent.parentPath`, which is
  // only populated on newer runtimes.
  await mkdir(binDir, { recursive: true });
  for await (const file of extractedBinaries) {
    if (!file.isFile()) {
      continue;
    }
    const sourcePath = join(sourceDir, file.name);
    const installPath = join(binDir, file.name);
    const relativeSource = relative(dirname(installPath), sourcePath);

    await unlink(installPath).catch(noop);
    try {
      await symlink(relativeSource, installPath);
    } catch (linkError) {
      if (
        !(
          isCodedError(linkError) && ['EPERM', 'EXDEV'].includes(linkError.code)
        )
      ) {
        throw linkError;
      }
      await copyFile(sourcePath, installPath);
    }
    // Speculos has no `--version` flag (it exits 2 without app.elf), so the
    // binary is never executed here.
    say(`installed - ${installPath} (v${SPECULOS_VERSION})`);
  }
}

/**
 * Verify and install the bundled Speculos binary (hardcoded version).
 *
 * Binaries land in the directory checked by `getSpeculosBinaryPath()` and are
 * symlinked into `node_modules/.bin`. Fails closed if the bundled archive is
 * missing or does not match `bundled/checksums.json`.
 *
 * @param options - Installation options.
 * @returns The path to the installed speculos binary.
 */
export async function install(
  options: SpeculosupOptions = {},
): Promise<string> {
  const { platform, arch: targetArch } = resolveOptions(options);

  say(
    `installing bundled speculos v${SPECULOS_VERSION} for ${String(platform)} ${targetArch}`,
  );

  const installDir = getInstallDir(options);
  const binDir = join(
    // eslint-disable-next-line no-restricted-globals
    process.cwd(),
    'node_modules',
    '.bin',
  );

  const packageDir = resolvePackageDir();
  if (!packageDir) {
    throw new Error(
      'Unable to resolve the speculos-up package directory; cannot locate bundled archive or checksums.',
    );
  }

  const bundledArchive = getBundledArchivePath(
    SPECULOS_VERSION,
    platform,
    targetArch,
    packageDir,
  );
  if (!bundledArchive) {
    throw new Error(
      `No bundled Speculos archive found for v${SPECULOS_VERSION} (${String(platform)} ${targetArch}).`,
    );
  }

  const checksumValid = await verifyBundledChecksum(bundledArchive, packageDir);
  if (!checksumValid) {
    throw new Error(
      `Checksum verification failed for bundled archive "${basename(bundledArchive)}".`,
    );
  }

  const extractedBinaries = await checkAndExtractLocalBinaries(
    bundledArchive,
    installDir,
  );

  await installBinaries(extractedBinaries, binDir, installDir);

  say('done!');

  return getBinaryPath(installDir);
}

/**
 * Remove a cached speculos installation. Only the default cache directory or a
 * path inside it is deletable; anything else throws.
 *
 * @param options - Installation options.
 */
export async function cleanCache(
  options: SpeculosupOptions = {},
): Promise<void> {
  const cacheRoot = getDefaultCacheDir();
  const cacheDir = options.cacheDir ?? cacheRoot;
  if (!isPathWithin(cacheRoot, cacheDir)) {
    throw new Error(
      `Refusing to delete "${cacheDir}" because it is outside the speculos-up cache root "${cacheRoot}".`,
    );
  }
  await rm(cacheDir, RM_OPTIONS);
  say('cache cleaned');
}
