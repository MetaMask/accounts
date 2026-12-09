import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function makeTempDir(name: string): Promise<string> {
  return mkdtemp(join(tmpdir(), `speculos-up-${name}-`));
}
