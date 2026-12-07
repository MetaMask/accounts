import type { DockerRunner } from './docker-manager';
import { TrezorDockerManager } from './docker-manager';

function createManager(calls: string[][]): TrezorDockerManager {
  const runner: DockerRunner = async (file, args) => {
    calls.push([file, ...args]);
    return { stdout: '', stderr: '' };
  };
  return new TrezorDockerManager({ composeFile: '/tmp/trezor.yml', runner });
}

describe('TrezorDockerManager', () => {
  it('runs docker compose up -d with the given compose file', async () => {
    const calls: string[][] = [];
    await createManager(calls).start();
    expect(calls[0]).toStrictEqual([
      'docker',
      'compose',
      '-f',
      '/tmp/trezor.yml',
      'up',
      '-d',
    ]);
  });

  it('runs docker compose down on stop', async () => {
    const calls: string[][] = [];
    await createManager(calls).stop();
    expect(calls[0]).toStrictEqual([
      'docker',
      'compose',
      '-f',
      '/tmp/trezor.yml',
      'down',
    ]);
  });
});
