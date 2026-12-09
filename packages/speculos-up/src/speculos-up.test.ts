import { createHash } from 'node:crypto';
import { join } from 'node:path';

import { getInstallDir, getSpeculosBinaryPath, isSpeculosInstalled } from '.';
import { withTempFile } from '../tests/helpers';
import { Architecture, Platform } from './types';
import {
  computeFileSha256,
  getBundledArchivePath,
  getDefaultCacheDir,
  getRequiredChecksum,
  getVersion,
  isPathWithin,
  loadChecksumsFile,
  normalizeSystemArchitecture,
  SPECULOS_VERSION,
} from './utils';

function withXdgCacheHome(value: string, callback: () => void): void {
  // eslint-disable-next-line n/no-process-env
  const previous = process.env.XDG_CACHE_HOME;
  // eslint-disable-next-line n/no-process-env
  process.env.XDG_CACHE_HOME = value;
  try {
    return callback();
  } finally {
    // eslint-disable-next-line n/no-process-env
    process.env.XDG_CACHE_HOME = previous;
  }
}

describe('speculos-up', () => {
  describe('defaults', () => {
    it('hardcodes a semver Speculos version', () => {
      expect(SPECULOS_VERSION).toMatch(/^\d+\.\d+\.\d+$/u);
    });
  });

  describe('normalizeSystemArchitecture', () => {
    it('returns Arm64 for arm64 input', () => {
      expect(normalizeSystemArchitecture('arm64')).toBe(Architecture.Arm64);
    });

    it('returns Arm64 for aarch64 input', () => {
      expect(normalizeSystemArchitecture('aarch64')).toBe(Architecture.Arm64);
    });

    it('returns Amd64 for x64 input', () => {
      expect(normalizeSystemArchitecture('x64')).toBe(Architecture.Amd64);
    });

    it('returns Amd64 for amd64 input', () => {
      expect(normalizeSystemArchitecture('amd64')).toBe(Architecture.Amd64);
    });

    it.each(['arm', 'armv7l', 'ia32', 's390x', 'ppc64', 'mips'])(
      'throws for unsupported architecture "%s"',
      (unsupported) => {
        expect(() => normalizeSystemArchitecture(unsupported)).toThrow(
          /Unsupported system architecture/u,
        );
      },
    );
  });

  describe('getDefaultCacheDir', () => {
    it('returns a path containing speculos-up', () => {
      expect(getDefaultCacheDir()).toContain('speculos-up');
    });

    it('uses XDG_CACHE_HOME when set to an absolute path', () => {
      withXdgCacheHome('/tmp/xdg-cache', () => {
        expect(getDefaultCacheDir()).toBe(
          '/tmp/xdg-cache/metamask/speculos-up',
        );
      });
    });

    it('ignores a relative XDG_CACHE_HOME', () => {
      withXdgCacheHome('relative/cache', () => {
        expect(getDefaultCacheDir()).not.toContain('relative/cache');
      });
    });
  });

  describe('computeFileSha256', () => {
    it('computes the SHA-256 hex digest of a file', async () => {
      const content = 'hello speculos-up\n';
      const expected = createHash('sha256').update(content).digest('hex');
      await withTempFile('sha', 'payload.bin', content, async (filePath) => {
        expect(await computeFileSha256(filePath)).toBe(expected);
      });
    });

    it('throws for a nonexistent file', async () => {
      await expect(
        computeFileSha256('/nonexistent/speculos-up/file.txt'),
      ).rejects.toThrow(/ENOENT/u);
    });
  });

  describe('loadChecksumsFile', () => {
    it('loads a valid checksums map', async () => {
      await withTempFile(
        'checksums-ok',
        'checksums.json',
        JSON.stringify({ 'a.tar.gz': 'deadbeef' }),
        async (filePath) => {
          expect(await loadChecksumsFile(filePath)).toStrictEqual({
            'a.tar.gz': 'deadbeef',
          });
        },
      );
    });

    it('throws when the file does not exist', async () => {
      await expect(
        loadChecksumsFile('/nonexistent/speculos-up/checksums.json'),
      ).rejects.toThrow(/Unable to read checksums file/u);
    });

    it('throws when the file is malformed JSON', async () => {
      await withTempFile(
        'checksums-bad-json',
        'checksums.json',
        '{not valid json',
        async (filePath) => {
          await expect(loadChecksumsFile(filePath)).rejects.toThrow(
            /not valid JSON/u,
          );
        },
      );
    });

    it('throws when the file contains an array instead of an object', async () => {
      await withTempFile(
        'checksums-array',
        'checksums.json',
        '["deadbeef"]',
        async (filePath) => {
          await expect(loadChecksumsFile(filePath)).rejects.toThrow(
            /JSON object/u,
          );
        },
      );
    });

    it('throws when an entry has a non-string or empty checksum', async () => {
      await withTempFile(
        'checksums-empty-value',
        'checksums.json',
        JSON.stringify({ 'a.tar.gz': '' }),
        async (filePath) => {
          await expect(loadChecksumsFile(filePath)).rejects.toThrow(
            /invalid checksum/u,
          );
        },
      );
    });
  });

  describe('getRequiredChecksum', () => {
    it('returns the checksum when the archive is listed', async () => {
      await withTempFile(
        'required-ok',
        'checksums.json',
        JSON.stringify({ 'a.tar.gz': 'abcd1234' }),
        async (filePath) => {
          expect(await getRequiredChecksum(filePath, 'a.tar.gz')).toBe(
            'abcd1234',
          );
        },
      );
    });

    it('throws when the archive is missing from checksums.json', async () => {
      await withTempFile(
        'required-missing',
        'checksums.json',
        JSON.stringify({ 'other.tar.gz': 'abcd1234' }),
        async (filePath) => {
          await expect(
            getRequiredChecksum(filePath, 'missing.tar.gz'),
          ).rejects.toThrow(/No checksum recorded/u);
        },
      );
    });
  });

  describe('getVersion', () => {
    it('returns the output of --version without the trailing newline', () => {
      const version = getVersion(process.execPath);
      expect(version).toBe(process.version);
    });

    it('throws when the binary does not exist', () => {
      expect(() => getVersion('/nonexistent/speculos-up/binary')).toThrow(
        /Failed to get version/u,
      );
    });
  });

  describe('isPathWithin', () => {
    it('accepts the root directory itself', () => {
      expect(isPathWithin('/tmp/cache-root', '/tmp/cache-root')).toBe(true);
    });

    it('accepts a nested subdirectory', () => {
      expect(
        isPathWithin('/tmp/cache-root', join('/tmp/cache-root', 'sub', 'dir')),
      ).toBe(true);
    });

    it('rejects a sibling directory sharing a string prefix', () => {
      expect(isPathWithin('/tmp/cache-root', '/tmp/cache-root-other')).toBe(
        false,
      );
    });

    it('rejects parent traversal outside the root', () => {
      expect(
        isPathWithin('/tmp/cache-root', '/tmp/cache-root/../outside'),
      ).toBe(false);
    });
  });
  describe('getBundledArchivePath', () => {
    it('returns a path for a bundled archive that exists', () => {
      const packageDir = join(__dirname, '..');
      const result = getBundledArchivePath(
        SPECULOS_VERSION,
        Platform.Linux,
        Architecture.Amd64,
        packageDir,
      );
      expect(result).toMatch(
        /bundled\/speculos-v0\.27\.8-linux-amd64\.tar\.gz$/u,
      );
    });

    it('returns null when no bundled archive exists', () => {
      const packageDir = join(__dirname, '..');
      const result = getBundledArchivePath(
        '99.99.99',
        Platform.Linux,
        Architecture.Amd64,
        packageDir,
      );
      expect(result).toBeNull();
    });
  });
  describe('getInstallDir', () => {
    it('includes version, platform, and arch', () => {
      const dir = getInstallDir();
      expect(dir).toContain(`speculos-${SPECULOS_VERSION}`);
      expect(dir).toContain('linux');
    });

    it('uses custom cache dir', () => {
      const dir = getInstallDir({
        cacheDir: '/tmp/test',
        arch: Architecture.Amd64,
      });
      expect(dir).toBe(`/tmp/test/speculos-${SPECULOS_VERSION}-linux-amd64`);
    });

    it('uses custom arch', () => {
      const dir = getInstallDir({ arch: Architecture.Arm64 });
      expect(dir).toContain(`speculos-${SPECULOS_VERSION}-linux-arm64`);
    });
  });

  describe('getSpeculosBinaryPath', () => {
    it('returns null when the managed binary is not installed', () => {
      const options = { cacheDir: '/tmp/nonexistent-speculos-up-test' };
      expect(isSpeculosInstalled(options)).toBe(false);
      expect(getSpeculosBinaryPath(options)).toBeNull();
    });
  });
});
