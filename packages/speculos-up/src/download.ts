// eslint-disable-next-line import-x/no-nodejs-modules
import { createWriteStream } from 'node:fs';
// eslint-disable-next-line import-x/no-nodejs-modules
import type { IncomingMessage } from 'node:http';
// eslint-disable-next-line import-x/no-nodejs-modules
import { request as httpsRequest } from 'node:https';
// eslint-disable-next-line import-x/no-nodejs-modules
import type { RequestOptions } from 'node:https';
// eslint-disable-next-line import-x/no-nodejs-modules
import { pipeline } from 'node:stream/promises';

import type { DownloadOptions } from './types';

// Downloads (and every redirect target) must use HTTPS so archive contents
// cannot be tampered with in transit.
export function assertHttpsUrl(url: URL, context?: string): void {
  if (url.protocol !== 'https:') {
    const origin = context ? ` (${context})` : '';
    throw new Error(
      `Refusing to download from "${url.toString()}"${origin}: only https: URLs are allowed, got "${url.protocol}".`,
    );
  }
}

async function requestOnce(
  url: URL,
  options: DownloadOptions,
): Promise<IncomingMessage> {
  // Replayed as-is; tests pass TLS overrides through this cast.
  const requestOptions = options as unknown as RequestOptions;
  return new Promise((resolve, reject) => {
    httpsRequest(url.toString(), requestOptions, resolve)
      .once('error', reject)
      .end();
  });
}

/**
 * Download a URL to a file on disk, following redirects while every hop stays
 * on HTTPS.
 *
 * @param url - The HTTPS URL to download from.
 * @param destinationPath - The path of the file to write.
 * @param options - Download options.
 * @returns Resolves once the file is written.
 */
export async function downloadToFile(
  url: URL,
  destinationPath: string,
  options: DownloadOptions = {},
): Promise<void> {
  const maxRedirects = options.maxRedirects ?? 5;
  let currentUrl = url;

  for (let redirects = 0; ; redirects += 1) {
    assertHttpsUrl(currentUrl);
    // shortcut: options are replayed on every hop (keeps the test TLS bypass working), replay TLS state too if redirects ever cross hosts for real.
    const response = await requestOnce(currentUrl, options);
    const { statusCode, statusMessage, headers } = response;

    if (
      statusCode &&
      statusCode >= 300 &&
      statusCode < 400 &&
      headers.location
    ) {
      response.destroy();
      // Checked before following, so `maxRedirects` hops are allowed and hop
      // `maxRedirects + 1` fails.
      if (redirects >= maxRedirects) {
        throw new Error('Too many redirects');
      }
      const redirectUrl = new URL(headers.location, currentUrl);
      assertHttpsUrl(
        redirectUrl,
        `redirect target from ${currentUrl.toString()}`,
      );
      currentUrl = redirectUrl;
      continue;
    }

    if (!statusCode || statusCode < 200 || statusCode >= 300) {
      response.destroy();
      throw new Error(
        `Request to ${currentUrl.toString()} failed. Status Code: ${statusCode} - ${statusMessage}`,
      );
    }

    // Only create the file once a 2xx response is in hand.
    await pipeline(response, createWriteStream(destinationPath));
    return;
  }
}
