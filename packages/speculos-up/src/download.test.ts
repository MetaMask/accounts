import { execFile } from 'node:child_process';
import { readFile, rm, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer } from 'node:https';
import type { Server } from 'node:https';
import { join } from 'node:path';

import { makeTempDir } from '../tests/helpers';
import { assertHttpsUrl, downloadToFile } from './download';
import type { DownloadOptions } from './types';

// Assert that no file was created at `filePath`.
async function expectNoFile(filePath: string): Promise<void> {
  await expect(stat(filePath)).rejects.toThrow(/ENOENT/u);
}

describe('download', () => {
  describe('assertHttpsUrl', () => {
    it('accepts https URLs', () => {
      expect(() =>
        assertHttpsUrl(new URL('https://github.com/example/archive.tar.gz')),
      ).not.toThrow();
    });

    it('rejects http URLs', () => {
      expect(() =>
        assertHttpsUrl(new URL('http://github.com/example/archive.tar.gz')),
      ).toThrow(/only https: URLs are allowed, got "http:"/u);
    });

    it('rejects other protocols', () => {
      expect(() =>
        assertHttpsUrl(new URL('ftp://github.com/example/archive.tar.gz')),
      ).toThrow(/got "ftp:"/u);
    });

    it('includes redirect context in the error when provided', () => {
      expect(() =>
        assertHttpsUrl(
          new URL('http://evil.example.com/archive.tar.gz'),
          'redirect target from https://github.com/example',
        ),
      ).toThrow(/redirect target from https:\/\/github\.com\/example/u);
    });
  });

  describe('downloadToFile', () => {
    it('rejects http URLs without creating the destination file', async () => {
      const tempDir = await makeTempDir('download-http');
      try {
        const destinationPath = join(tempDir, 'archive.tar.gz');
        await expect(
          downloadToFile(
            new URL('http://github.com/example/archive.tar.gz'),
            destinationPath,
          ),
        ).rejects.toThrow(/only https: URLs are allowed/u);
        await expectNoFile(destinationPath);
      } finally {
        await rm(tempDir, { recursive: true, force: true });
      }
    });

    it('rejects other insecure protocols without creating the destination file', async () => {
      const tempDir = await makeTempDir('download-file-url');
      try {
        const destinationPath = join(tempDir, 'passwd');
        await expect(
          downloadToFile(new URL('file:///etc/passwd'), destinationPath),
        ).rejects.toThrow(/only https: URLs are allowed, got "file:"/u);
        await expectNoFile(destinationPath);
      } finally {
        await rm(tempDir, { recursive: true, force: true });
      }
    });
  });

  describe('against a local HTTPS server', () => {
    const archiveContent = 'archive-bytes';
    // The local test server uses a self-signed certificate; the download
    // options carry `rejectUnauthorized: false` through to Node's HTTPS
    // request so the handshake succeeds in tests.
    const insecureTlsOptions = {
      rejectUnauthorized: false,
    } as unknown as DownloadOptions;

    let server: Server;
    let serverUrl: string;
    let certDir: string;

    const handler = (req: IncomingMessage, res: ServerResponse): void => {
      if (req.url === '/archive.tar.gz') {
        res.writeHead(200, { 'content-type': 'application/gzip' });
        res.end(archiveContent);
        return;
      }
      if (req.url === '/redirect-to-archive') {
        res.writeHead(302, { location: '/archive.tar.gz' });
        res.end();
        return;
      }
      if (req.url === '/redirect-to-http') {
        const { port } = server.address() as { port: number };
        res.writeHead(302, {
          location: `http://127.0.0.1:${port}/archive.tar.gz`,
        });
        res.end();
        return;
      }
      if ((req.url ?? '').match(/^\/loop/u)) {
        // Infinite redirect loop.
        res.writeHead(302, { location: req.url });
        res.end();
        return;
      }
      res.writeHead(404);
      res.end('not found');
    };

    beforeAll(async () => {
      certDir = await makeTempDir('tls');
      const keyPath = join(certDir, 'key.pem');
      const certPath = join(certDir, 'cert.pem');
      await new Promise<void>((resolve, reject) => {
        execFile(
          'openssl',
          [
            'req',
            '-x509',
            '-newkey',
            'rsa:2048',
            '-keyout',
            keyPath,
            '-out',
            certPath,
            '-days',
            '1',
            '-nodes',
            '-subj',
            '/CN=localhost',
          ],
          (error: Error | null) => {
            if (error) {
              reject(error);
              return;
            }
            resolve();
          },
        );
      });
      server = createServer(
        { key: await readFile(keyPath), cert: await readFile(certPath) },
        handler,
      );
      await new Promise<void>((resolve) => {
        server.listen(0, '127.0.0.1', () => {
          resolve();
        });
      });
      const address = server.address();
      if (address === null || typeof address === 'string') {
        throw new Error('Expected the test server to listen on a port.');
      }
      serverUrl = `https://127.0.0.1:${String(address.port)}`;
    }, 15000);

    afterAll(async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      });
      await rm(certDir, { recursive: true, force: true });
    });

    it('downloads a successful response to a file', async () => {
      const destinationPath = join(certDir, 'success.tar.gz');
      await downloadToFile(
        new URL(`${serverUrl}/archive.tar.gz`),
        destinationPath,
        insecureTlsOptions,
      );
      expect(await readFile(destinationPath, 'utf8')).toBe(archiveContent);
    }, 10000);

    it('follows https redirects', async () => {
      const destinationPath = join(certDir, 'redirected.tar.gz');
      await downloadToFile(
        new URL(`${serverUrl}/redirect-to-archive`),
        destinationPath,
        insecureTlsOptions,
      );
      expect(await readFile(destinationPath, 'utf8')).toBe(archiveContent);
    }, 10000);

    it('rejects a redirect that downgrades to http', async () => {
      const destinationPath = join(certDir, 'downgrade.tar.gz');
      await expect(
        downloadToFile(
          new URL(`${serverUrl}/redirect-to-http`),
          destinationPath,
          insecureTlsOptions,
        ),
      ).rejects.toThrow(/only https: URLs are allowed/u);
      await expectNoFile(destinationPath);
    }, 10000);

    it('rejects non-2xx status codes', async () => {
      const destinationPath = join(certDir, 'missing.tar.gz');
      await expect(
        downloadToFile(
          new URL(`${serverUrl}/missing`),
          destinationPath,
          insecureTlsOptions,
        ),
      ).rejects.toThrow(/failed\. Status Code: 404/u);
      await expectNoFile(destinationPath);
    }, 10000);

    it('rejects when too many redirects are followed', async () => {
      const destinationPath = join(certDir, 'loop.tar.gz');
      await expect(
        downloadToFile(new URL(`${serverUrl}/loop-1`), destinationPath, {
          ...insecureTlsOptions,
          maxRedirects: 1,
        }),
      ).rejects.toThrow(/Too many redirects/u);
      await expectNoFile(destinationPath);
    }, 10000);

    it('rejects when the connection fails', async () => {
      const destinationPath = join(certDir, 'refused.tar.gz');
      await expect(
        downloadToFile(
          new URL('https://127.0.0.1:1/archive.tar.gz'),
          destinationPath,
          insecureTlsOptions,
        ),
      ).rejects.toThrow(/ECONNREFUSED/u);
      await expectNoFile(destinationPath);
    }, 10000);
  });
});
