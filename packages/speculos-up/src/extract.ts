// eslint-disable-next-line import-x/no-nodejs-modules
import { createReadStream } from 'node:fs';
// eslint-disable-next-line import-x/no-nodejs-modules
import { mkdir, rename, rm, stat } from 'node:fs/promises';
// eslint-disable-next-line import-x/no-nodejs-modules
import { join } from 'node:path';
// eslint-disable-next-line import-x/no-nodejs-modules
import type { Readable } from 'node:stream';
// eslint-disable-next-line import-x/no-nodejs-modules
import { createGunzip } from 'node:zlib';
import { extract as extractTar } from 'tar';
import type { ReadEntry } from 'tar';

import { BINARY_NAME, getErrorMessage, RM_OPTIONS } from './utils';

/** Abort extraction past 1 GiB decompressed, to blunt decompression bombs. */
export const DEFAULT_MAX_DECOMPRESSED_ARCHIVE_BYTES = 1024 * 1024 * 1024;

export type ExtractOptions = {
  /** Maximum decompressed size of the archive, in bytes. */
  maxDecompressedBytes?: number;
};

// Only regular files and directories may be extracted.
function isAllowedTarEntryType(entryType: string): boolean {
  return [
    'File',
    'OldFile',
    'ContiguousFile',
    'Directory',
    'GNUDumpDir',
  ].includes(entryType);
}

// Hardened extraction: strict mode and `onwarn` turn warnings into errors,
// links and other special entries are filtered out, decompressed size is capped.
async function extractTarGzArchive(
  source: Readable,
  destinationDir: string,
  maxDecompressedBytes: number,
): Promise<void> {
  let decompressedBytes = 0;

  const gunzip = createGunzip();
  // Forward source read errors into the gunzip stream so iteration rejects.
  source.on('error', (error) => gunzip.destroy(error));
  source.pipe(gunzip);

  const decompressedChunks = (async function* (): AsyncGenerator<Buffer> {
    try {
      for await (const chunk of gunzip) {
        decompressedBytes += chunk.length;
        if (decompressedBytes > maxDecompressedBytes) {
          throw new Error(
            `Archive decompressed size exceeds the allowed maximum of ${maxDecompressedBytes} bytes.`,
          );
        }
        yield chunk;
      }
    } finally {
      gunzip.destroy();
      source.destroy();
    }
  })();

  const unsafeEntries: { path: string; type: string }[] = [];
  await extractTar({
    cwd: destinationDir,
    input: decompressedChunks,
    strict: true,
    onwarn: (code, message) => {
      throw new Error(`tar extraction warning (${code}): ${message}`);
    },
    filter: (entryPath: string, entry: ReadEntry): boolean => {
      if (!isAllowedTarEntryType(entry.type)) {
        unsafeEntries.push({ path: entryPath, type: entry.type });
        return false;
      }
      return true;
    },
  });

  const firstUnsafeEntry = unsafeEntries[0];
  if (firstUnsafeEntry !== undefined) {
    throw new Error(
      `Refusing to extract unsafe archive entry "${firstUnsafeEntry.path}" of type "${firstUnsafeEntry.type}": only regular files and directories are allowed.`,
    );
  }
}

// Extract into `dir` atomically (temp dir + rename), failing unless the
// archive contains the speculos binary.
export async function extractFromLocal(
  archivePath: string,
  dir: string,
  options: ExtractOptions = {},
): Promise<void> {
  const tempDir = `${dir}.extracting`;
  try {
    await rm(tempDir, RM_OPTIONS);
    await mkdir(tempDir, { recursive: true });

    await extractTarGzArchive(
      createReadStream(archivePath),
      tempDir,
      options.maxDecompressedBytes ?? DEFAULT_MAX_DECOMPRESSED_ARCHIVE_BYTES,
    );

    await stat(join(tempDir, BINARY_NAME));

    await rm(dir, RM_OPTIONS);
    await rename(tempDir, dir);
  } catch (error) {
    const rmErrors = (
      await Promise.allSettled([rm(tempDir, RM_OPTIONS), rm(dir, RM_OPTIONS)])
    )
      .filter((result) => result.status === 'rejected')
      .map((result) => getErrorMessage(result.reason));

    if (rmErrors.length > 0) {
      throw new Error(
        `Extraction failed and cleanup also failed: ${rmErrors.join(', ')}`,
      );
    }
    throw error;
  }
}
