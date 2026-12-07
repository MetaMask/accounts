import { link, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { create as createTarArchive } from 'tar';

import { createArchiveFixture, makeTempDir } from '../tests/helpers';
import { extractFromLocal } from './extract';
import { BINARY_NAME } from './utils';

describe('extract', () => {
  let tempDir: string;

  beforeAll(async () => {
    tempDir = await makeTempDir('extract');
  });

  afterAll(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  describe('extractFromLocal', () => {
    it('extracts a valid archive', async () => {
      const archivePath = join(tempDir, 'valid.tar.gz');
      await createArchiveFixture(archivePath, 'speculos-payload');
      const destination = join(tempDir, 'valid-dest');

      await extractFromLocal(archivePath, destination);

      expect(await readFile(join(destination, BINARY_NAME), 'utf8')).toBe(
        'speculos-payload',
      );
    }, 10000);

    it('rejects archives containing a symlink entry', async () => {
      const sourceDir = await makeTempDir('symlink-src');
      await writeFile(join(sourceDir, BINARY_NAME), 'payload', {
        mode: 0o755,
      });
      await symlink(BINARY_NAME, join(sourceDir, 'speculos-link'));
      const archivePath = join(tempDir, 'symlink.tar.gz');
      await createTarArchive(
        { cwd: sourceDir, file: archivePath, gzip: true },
        ['.'],
      );
      const destination = join(tempDir, 'symlink-dest');

      await expect(extractFromLocal(archivePath, destination)).rejects.toThrow(
        /Refusing to extract unsafe archive entry .*SymbolicLink/u,
      );

      // The temporary extraction directory must be cleaned up on failure.
      await expect(stat(`${destination}.extracting`)).rejects.toThrow(
        /ENOENT/u,
      );
      await expect(stat(destination)).rejects.toThrow(/ENOENT/u);
    }, 10000);

    it('rejects archives containing a hardlink entry', async () => {
      const sourceDir = await makeTempDir('hardlink-src');
      await writeFile(join(sourceDir, BINARY_NAME), 'payload', {
        mode: 0o755,
      });
      await link(
        join(sourceDir, BINARY_NAME),
        join(sourceDir, 'speculos-hardlink'),
      );
      const archivePath = join(tempDir, 'hardlink.tar.gz');
      await createTarArchive(
        { cwd: sourceDir, file: archivePath, gzip: true },
        ['.'],
      );
      const destination = join(tempDir, 'hardlink-dest');

      await expect(extractFromLocal(archivePath, destination)).rejects.toThrow(
        /Refusing to extract unsafe archive entry .*Link/u,
      );
    }, 10000);

    it('aborts archives that decompress beyond the configured size cap', async () => {
      const archivePath = join(tempDir, 'oversized.tar.gz');
      // Highly compressible content: tiny on disk, large when decompressed.
      await createArchiveFixture(archivePath, Buffer.alloc(64 * 1024, 0x61));
      const destination = join(tempDir, 'oversized-dest');

      await expect(
        extractFromLocal(archivePath, destination, {
          maxDecompressedBytes: 1024,
        }),
      ).rejects.toThrow(/exceeds the allowed maximum/u);

      await expect(stat(destination)).rejects.toThrow(/ENOENT/u);
    }, 10000);

    it('rejects archives that are not gzip-compressed', async () => {
      const sourceDir = await makeTempDir('plain-src');
      await writeFile(join(sourceDir, BINARY_NAME), 'payload');
      const archivePath = join(tempDir, 'plain.tar');
      // Deliberately create a plain (non-gzipped) tar archive.
      await createTarArchive({ cwd: sourceDir, file: archivePath }, ['.']);
      const destination = join(tempDir, 'plain-dest');

      await expect(extractFromLocal(archivePath, destination)).rejects.toThrow(
        /incorrect header check/u,
      );
    }, 10000);

    it('creates the destination directory even if the parent does not exist', async () => {
      const archivePath = join(tempDir, 'nested.tar.gz');
      await createArchiveFixture(archivePath, 'nested-payload');
      const destination = join(tempDir, 'nested', 'parent', 'dest');

      await extractFromLocal(archivePath, destination);

      const extractedStat = await stat(join(destination, BINARY_NAME));
      expect(extractedStat.isFile()).toBe(true);
    }, 10000);

    it('rejects archives that do not contain the speculos binary', async () => {
      const sourceDir = await makeTempDir('missing-binary-src');
      await writeFile(join(sourceDir, 'other-binary'), 'payload', {
        mode: 0o755,
      });
      const archivePath = join(tempDir, 'missing-binary.tar.gz');
      await createTarArchive(
        { cwd: sourceDir, file: archivePath, gzip: true },
        ['.'],
      );
      const destination = join(tempDir, 'missing-binary-dest');

      await expect(extractFromLocal(archivePath, destination)).rejects.toThrow(
        /ENOENT/u,
      );
      await expect(stat(destination)).rejects.toThrow(/ENOENT/u);
    }, 10000);
  });
});
