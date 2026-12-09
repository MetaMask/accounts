import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function makeTempDir(name: string): Promise<string> {
  return mkdtemp(join(tmpdir(), `speculos-up-${name}-`));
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
