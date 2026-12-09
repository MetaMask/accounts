import type { Dir } from 'node:fs';
import {
  mkdir,
  opendir,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';

import {
  checkAndExtractLocalBinaries,
  cleanCache,
  getInstallDir,
  getSpeculosBinaryPath,
  install,
  installBinaries,
  verifyBundledChecksum,
} from '.';
import { createArchiveFixture, makeTempDir } from '../tests/helpers';
import type { Platform } from './types';
import { BINARY_NAME } from './utils';
import * as utils from './utils';

const ARCHIVE_NAME = 'speculos-v0.27.8-linux-amd64.tar.gz';

// Create a package-like fixture directory with bundled/checksums.json.
async function writeChecksumsFile(
  packageDir: string,
  checksums: Record<string, string> | string,
): Promise<void> {
  await mkdir(join(packageDir, 'bundled'), { recursive: true });
  const contents =
    typeof checksums === 'string'
      ? checksums
      : `${JSON.stringify(checksums, null, 2)}\n`;
  await writeFile(join(packageDir, 'bundled', 'checksums.json'), contents);
}

// Read the entries of a directory handle.
async function readDirEntries(dir: Dir): Promise<string[]> {
  const entries: string[] = [];
  for await (const entry of dir) {
    entries.push(entry.name);
  }
  return entries;
}

describe('index security paths', () => {
  let tempDir: string;

  beforeAll(async () => {
    tempDir = await makeTempDir('index');
  });

  afterAll(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  describe('verifyBundledChecksum', () => {
    it('returns true when the checksum matches', async () => {
      const packageDir = join(tempDir, 'verify-ok');
      const archivePath = join(packageDir, 'bundled', ARCHIVE_NAME);
      const checksum = await createArchiveFixture(archivePath);
      await writeChecksumsFile(packageDir, { [ARCHIVE_NAME]: checksum });

      expect(await verifyBundledChecksum(archivePath, packageDir)).toBe(true);
    });

    it('returns false when the checksum does not match', async () => {
      const packageDir = join(tempDir, 'verify-mismatch');
      const archivePath = join(packageDir, 'bundled', ARCHIVE_NAME);
      await createArchiveFixture(archivePath);
      await writeChecksumsFile(packageDir, {
        [ARCHIVE_NAME]: 'deadbeef',
      });

      expect(await verifyBundledChecksum(archivePath, packageDir)).toBe(false);
    });

    it('throws when no checksum is recorded for the archive', async () => {
      const packageDir = join(tempDir, 'verify-missing-entry');
      const archivePath = join(packageDir, 'bundled', ARCHIVE_NAME);
      await createArchiveFixture(archivePath);
      await writeChecksumsFile(packageDir, {
        'some-other-archive.tar.gz': 'abc123',
      });

      await expect(
        verifyBundledChecksum(archivePath, packageDir),
      ).rejects.toThrow(/No checksum recorded/u);
    });

    it('throws when checksums.json is malformed', async () => {
      const packageDir = join(tempDir, 'verify-malformed');
      const archivePath = join(packageDir, 'bundled', ARCHIVE_NAME);
      await createArchiveFixture(archivePath);
      await writeChecksumsFile(packageDir, '{ not valid json');

      await expect(
        verifyBundledChecksum(archivePath, packageDir),
      ).rejects.toThrow(/not valid JSON/u);
    });

    it('throws when checksums.json is unreadable', async () => {
      const packageDir = join(tempDir, 'verify-unreadable');
      const archivePath = join(packageDir, 'bundled', ARCHIVE_NAME);
      await createArchiveFixture(archivePath);
      // No checksums.json written at all.

      await expect(
        verifyBundledChecksum(archivePath, packageDir),
      ).rejects.toThrow(/Unable to read checksums file/u);
    });

    it('throws when checksums.json is not an object', async () => {
      const packageDir = join(tempDir, 'verify-not-object');
      const archivePath = join(packageDir, 'bundled', ARCHIVE_NAME);
      await createArchiveFixture(archivePath);
      await writeChecksumsFile(packageDir, '["not", "an", "object"]');

      await expect(
        verifyBundledChecksum(archivePath, packageDir),
      ).rejects.toThrow(/must contain a JSON object/u);
    });
  });

  describe('checkAndExtractLocalBinaries', () => {
    it('extracts into an empty cache directory instead of treating it as found', async () => {
      const archivePath = join(tempDir, 'local-empty-cache.tar.gz');
      await createArchiveFixture(archivePath);
      const cachePath = join(
        tempDir,
        `local-empty-cache-${Math.random().toString(36).slice(2)}`,
      );
      // The cache directory exists but is empty — previously this was
      // mistakenly treated as an installation.
      await mkdir(cachePath, { recursive: true });

      const dir = await checkAndExtractLocalBinaries(archivePath, cachePath);
      const entries = await readDirEntries(dir);

      expect(entries).toContain(BINARY_NAME);
      const binaryStat = await stat(join(cachePath, BINARY_NAME));
      expect(binaryStat.isFile()).toBe(true);
    });

    it('uses the cache without extracting when the binary exists', async () => {
      const cachePath = join(
        tempDir,
        `local-hit-${Math.random().toString(36).slice(2)}`,
      );
      await mkdir(cachePath, { recursive: true });
      await writeFile(join(cachePath, BINARY_NAME), 'cached-payload', {
        mode: 0o755,
      });

      // The archive path is deliberately invalid: a cache hit must not
      // even attempt to read it.
      const dir = await checkAndExtractLocalBinaries(
        join(tempDir, 'does-not-exist.tar.gz'),
        cachePath,
      );
      const entries = await readDirEntries(dir);

      expect(entries).toContain(BINARY_NAME);
    });
  });

  describe('installBinaries', () => {
    it('symlinks (or copies) cached binaries into the bin directory', async () => {
      const cachePath = join(tempDir, 'install-cache');
      await mkdir(cachePath, { recursive: true });
      await writeFile(
        join(cachePath, BINARY_NAME),
        '#!/bin/sh\necho "speculos 0.27.8"\n',
        { mode: 0o755 },
      );
      const binDir = join(tempDir, 'install-bin');

      await installBinaries(await opendir(cachePath), binDir, cachePath);

      const installedStat = await stat(join(binDir, BINARY_NAME));
      expect(installedStat.isFile() || installedStat.isSymbolicLink()).toBe(
        true,
      );
    });

    it('resolves entry paths from sourceDir without requiring Dirent.parentPath', async () => {
      const sourceDir = join(tempDir, 'install-fallback-source');
      await mkdir(sourceDir, { recursive: true });
      const payload = '#!/bin/sh\necho "speculos 0.27.8"\n';
      await writeFile(join(sourceDir, BINARY_NAME), payload, {
        mode: 0o755,
      });
      const binDir = join(tempDir, 'install-fallback-bin');

      const entries = [{ isFile: (): boolean => true, name: BINARY_NAME }];
      const syntheticDir = {
        async *[Symbol.asyncIterator](): AsyncGenerator<{
          isFile: () => boolean;
          name: string;
        }> {
          for (const entry of entries) {
            yield entry;
          }
        },
      } as unknown as Dir;

      await installBinaries(syntheticDir, binDir, sourceDir);

      const installedPath = join(binDir, BINARY_NAME);
      const installedStat = await stat(installedPath);
      expect(installedStat.isFile() || installedStat.isSymbolicLink()).toBe(
        true,
      );
      // The installed entry must point at the file in `sourceDir`.
      expect(await readFile(installedPath, 'utf8')).toBe(payload);
    });
  });

  describe('install', () => {
    it('installs from a warm cache after verifying the bundled archive checksum', async () => {
      const cacheDir = await makeTempDir('install-cache-dir');
      const cwdDir = await makeTempDir('install-cwd');
      const installDir = getInstallDir({ cacheDir });
      await mkdir(installDir, { recursive: true });
      // Like the real binary, this exits 2 for `--version`: install() must not
      // execute the binary.
      await writeFile(
        join(installDir, BINARY_NAME),
        '#!/bin/sh\necho "speculos: error: app.elf is required" >&2\nexit 2\n',
        { mode: 0o755 },
      );

      const cwdSpy = jest.spyOn(process, 'cwd').mockReturnValue(cwdDir);
      try {
        const binaryPath = await install({ cacheDir });
        expect(binaryPath).toBe(join(installDir, BINARY_NAME));
        expect(getSpeculosBinaryPath({ cacheDir })).toBe(
          join(installDir, BINARY_NAME),
        );

        const installed = await readdir(join(cwdDir, 'node_modules', '.bin'));
        expect(installed).toContain(BINARY_NAME);
      } finally {
        cwdSpy.mockRestore();
        await rm(cacheDir, { recursive: true, force: true });
        await rm(cwdDir, { recursive: true, force: true });
      }
    }, 15000);

    it('throws when no bundled archive exists for the requested platform', async () => {
      await expect(
        install({
          platform: 'darwin' as Platform,
          cacheDir: join(tempDir, 'missing-bundled-cache'),
        }),
      ).rejects.toThrow(/No bundled Speculos archive found/u);
    });

    it('throws without creating a cache when the bundled archive fails checksum verification', async () => {
      const cacheDir = join(tempDir, 'checksum-mismatch-cache');
      const utilsSpy = jest
        .spyOn(utils, 'getRequiredChecksum')
        .mockResolvedValue('deadbeef');

      try {
        await expect(install({ cacheDir })).rejects.toThrow(
          /Checksum verification failed for bundled archive/u,
        );
        await expect(stat(cacheDir)).rejects.toThrow(/ENOENT/u);
      } finally {
        utilsSpy.mockRestore();
      }
    }, 15000);
  });

  describe('built artifact package directory resolution', () => {
    const builtCjsPath = join(__dirname, '..', 'dist', 'index.cjs');

    function isBuiltArtifactAvailable(): boolean {
      try {
        createRequire(__filename).resolve(builtCjsPath);
        return true;
      } catch {
        return false;
      }
    }

    const describeWhenBuilt = isBuiltArtifactAvailable()
      ? describe
      : describe.skip;

    describeWhenBuilt('published CJS build', () => {
      it('resolves the package directory from the CJS build', async () => {
        const builtRequire = createRequire(__filename);
        const artifact: typeof import('.') = builtRequire(builtCjsPath);

        // Reaching the missing-archive error proves resolvePackageDir()
        // succeeded from dist/index.cjs instead of failing on package lookup.
        await expect(
          artifact.install({
            platform: 'darwin' as Platform,
            cacheDir: join(tempDir, 'built-cjs-cache'),
          }),
        ).rejects.toThrow(/No bundled Speculos archive found/u);
      }, 15000);
    });
  });

  describe('cleanCache', () => {
    it('deletes the default cache directory', async () => {
      const cacheRoot = await makeTempDir('clean-root');
      const speculosRoot = join(cacheRoot, 'metamask', 'speculos-up');
      await mkdir(speculosRoot, { recursive: true });
      const utilsSpy = jest
        .spyOn(utils, 'getDefaultCacheDir')
        .mockReturnValue(speculosRoot);

      try {
        await cleanCache();
        await expect(stat(speculosRoot)).rejects.toThrow(/ENOENT/u);
      } finally {
        utilsSpy.mockRestore();
        await rm(cacheRoot, { recursive: true, force: true });
      }
    });

    it('deletes a cache directory inside the cache root', async () => {
      const cacheRoot = await makeTempDir('clean-inside-root');
      const speculosRoot = join(cacheRoot, 'metamask', 'speculos-up');
      const target = join(speculosRoot, 'some-hash');
      await mkdir(target, { recursive: true });
      await writeFile(join(target, 'speculos'), 'payload');
      const utilsSpy = jest
        .spyOn(utils, 'getDefaultCacheDir')
        .mockReturnValue(speculosRoot);

      try {
        await cleanCache({ cacheDir: target });
        await expect(stat(target)).rejects.toThrow(/ENOENT/u);
      } finally {
        utilsSpy.mockRestore();
        await rm(cacheRoot, { recursive: true, force: true });
      }
    });

    it('refuses to delete a directory outside the cache root', async () => {
      const cacheRoot = await makeTempDir('clean-outside-root');
      const speculosRoot = join(cacheRoot, 'metamask', 'speculos-up');
      const victim = join(cacheRoot, 'important-data');
      await mkdir(victim, { recursive: true });
      await writeFile(join(victim, 'do-not-delete.txt'), 'important');
      const utilsSpy = jest
        .spyOn(utils, 'getDefaultCacheDir')
        .mockReturnValue(speculosRoot);

      try {
        await expect(cleanCache({ cacheDir: victim })).rejects.toThrow(
          /outside the speculos-up cache root/u,
        );
        // The directory must still exist.
        expect(await stat(join(victim, 'do-not-delete.txt'))).toBeDefined();
      } finally {
        utilsSpy.mockRestore();
        await rm(cacheRoot, { recursive: true, force: true });
      }
    });

    it('refuses to delete a directory reached via traversal outside the cache root', async () => {
      const cacheRoot = await makeTempDir('clean-traversal-root');
      const speculosRoot = join(cacheRoot, 'metamask', 'speculos-up');
      const utilsSpy = jest
        .spyOn(utils, 'getDefaultCacheDir')
        .mockReturnValue(speculosRoot);

      try {
        await expect(
          cleanCache({ cacheDir: join(speculosRoot, '..', '..', 'elsewhere') }),
        ).rejects.toThrow(/outside the speculos-up cache root/u);
      } finally {
        utilsSpy.mockRestore();
        await rm(cacheRoot, { recursive: true, force: true });
      }
    });
  });
});
