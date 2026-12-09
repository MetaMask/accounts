import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { create as createTarArchive } from 'tar';

import { BINARY_NAME, computeFileSha256 } from '../src/utils';

export async function makeTempDir(name: string): Promise<string> {
  return mkdtemp(join(tmpdir(), `speculos-up-${name}-`));
}

// Create a tar.gz containing an executable speculos payload; returns its checksum.
export async function createArchiveFixture(
  archivePath: string,
  payload: string | Buffer = '#!/bin/sh\necho "speculos version"\n',
): Promise<string> {
  const sourceDir = await makeTempDir('fixture-src');
  try {
    await writeFile(join(sourceDir, BINARY_NAME), payload, { mode: 0o755 });
    await mkdir(dirname(archivePath), { recursive: true });
    await createTarArchive({ cwd: sourceDir, file: archivePath, gzip: true }, [
      '.',
    ]);
  } finally {
    await rm(sourceDir, { recursive: true, force: true });
  }
  return computeFileSha256(archivePath);
}

// Write a file into a fresh temp dir, run `run`, then clean up.
export async function withTempFile(
  name: string,
  fileName: string,
  contents: string,
  run: (filePath: string) => Promise<void>,
): Promise<void> {
  const dir = await makeTempDir(name);
  try {
    const filePath = join(dir, fileName);
    await writeFile(filePath, contents);
    await run(filePath);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
