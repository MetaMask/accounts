import { bytesToBase64 } from '@metamask/utils';

import {
  checkKeyShare,
  createKey,
  getNetId,
  loadKeyShareBackup,
  registerClient,
  rotateKeyShares,
  setActiveEpoch,
  sign,
  storeKeyShareBackup,
} from './cloud.js';
import type { MoneyAccountSignatureRequest } from './types.js';

describe('cloud helpers', () => {
  let fetchSpy: jest.SpyInstance;

  beforeEach(() => {
    fetchSpy = jest.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  const okJson = (body: unknown): void => {
    fetchSpy.mockResolvedValue({
      ok: true,
      text: jest.fn().mockResolvedValue(JSON.stringify(body)),
    } as never);
  };

  const okEmpty = (): void => {
    fetchSpy.mockResolvedValue({
      ok: true,
      text: jest.fn().mockResolvedValue(''),
    } as never);
  };

  it('gets the server network id', async () => {
    okJson({ netId: 'server-1' });

    expect(
      await getNetId({
        baseURL: 'https://cloud.example',
        token: 'token-1',
      }),
    ).toBe('server-1');

    expect(fetchSpy).toHaveBeenCalledWith(
      'https://cloud.example/net-id',
      expect.objectContaining({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-1',
        },
        body: '{}',
      }),
    );
  });

  it('sends the import destination on backup download', async () => {
    okJson({ encryptedKeyShare: 'AQ==', epoch: 1 });
    await loadKeyShareBackup({
      baseURL: 'https://cloud.example',
      token: 'import-token',
      clientNetId: 'new-client',
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://cloud.example/load-key-share-backup?clientNetId=new-client',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('rejects cloud requests that time out', async () => {
    jest.useFakeTimers();
    try {
      fetchSpy.mockImplementation(async (_url: string, init?: RequestInit) => {
        const { signal } = init ?? {};
        if (!signal) {
          throw new Error('missing abort signal');
        }
        await new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            reject(
              new DOMException('The operation was aborted.', 'AbortError'),
            );
          });
        });
      });

      const pending = getNetId({
        baseURL: 'https://cloud.example',
        token: 'token-1',
      });
      await Promise.all([
        expect(pending).rejects.toThrow(
          'Failed to get server network id: timed out after 30000ms',
        ),
        jest.advanceTimersByTimeAsync(30_000),
      ]);
    } finally {
      jest.useRealTimers();
    }
  });

  it('rethrows cloud network errors that are not timeouts', async () => {
    fetchSpy.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(
      loadKeyShareBackup({
        baseURL: 'https://cloud.example',
        token: 'token-1',
      }),
    ).rejects.toThrow('Failed to fetch');
  });

  it('rejects a server network id response with the wrong shape', async () => {
    okJson({ netId: '' });

    await expect(
      getNetId({
        baseURL: 'https://cloud.example',
        token: 'token-1',
      }),
    ).rejects.toThrow(
      /^Failed to get server network id: bad response format$/u,
    );
  });

  it('throws when getting the server network id fails', async () => {
    fetchSpy.mockResolvedValue({
      ok: false,
      statusText: 'Unauthorized',
    } as never);

    await expect(
      getNetId({
        baseURL: 'https://cloud.example',
        token: 'token-1',
      }),
    ).rejects.toThrow('Failed to get server network id: Unauthorized');
  });

  it('starts cloud key generation', async () => {
    okEmpty();

    await createKey({
      baseURL: 'https://cloud.example',
      token: 'token-1',
      clientNetId: 'local-1',
      nonce: '0xnonce',
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      'https://cloud.example/create-key',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('throws when cloud key generation initialization fails', async () => {
    fetchSpy.mockResolvedValue({
      ok: false,
      statusText: 'Unauthorized',
    } as never);

    await expect(
      createKey({
        baseURL: 'https://cloud.example',
        token: 'token-1',
        clientNetId: 'local-1',
        nonce: '0xnonce',
      }),
    ).rejects.toThrow(
      'Failed to initialize cloud keygen session: Unauthorized',
    );
  });

  it('registers a client network id', async () => {
    okEmpty();

    await registerClient({
      baseURL: 'https://cloud.example',
      token: 'token-1',
      clientNetId: 'local-1',
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      'https://cloud.example/register-client',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('throws when client registration fails', async () => {
    fetchSpy.mockResolvedValue({
      ok: false,
      statusText: 'Forbidden',
    } as never);

    await expect(
      registerClient({
        baseURL: 'https://cloud.example',
        token: 'token-1',
        clientNetId: 'local-1',
      }),
    ).rejects.toThrow('Failed to register client: Forbidden');
  });

  it('starts a cloud sign session with epoch and base64-encoded message', async () => {
    okEmpty();
    const data = new Uint8Array([104, 105]); // "hi"

    expect(
      await sign({
        baseURL: 'https://cloud.example',
        token: 'token-1',
        clientNetId: 'local-1',
        nonce: '0xnonce',
        data,
        shareEpoch: 1,
      }),
    ).toBe('ok');

    const init = fetchSpy.mock.calls[0]?.[1] as {
      body: string;
      headers: Record<string, string>;
    };
    expect(init.headers.Authorization).toBe('Bearer token-1');
    const body = JSON.parse(init.body) as {
      data: string;
      shareEpoch: number;
      token?: string;
    };
    expect(body.data).toBe('aGk=');
    expect(body.shareEpoch).toBe(1);
    expect(body.token).toBeUndefined();
    expect(body).not.toHaveProperty('request');
  });

  it('sends the signature request with the hash', async () => {
    okEmpty();
    const request = {
      method: 'signPersonalMessage' as const,
      address: '0x1111111111111111111111111111111111111111' as const,
      message: '0x68656c6c6f' as const,
    };

    await sign({
      baseURL: 'https://cloud.example',
      token: 'token-1',
      clientNetId: 'local-1',
      nonce: '0xnonce',
      data: new Uint8Array([1]),
      shareEpoch: 1,
      request,
    });

    const body = JSON.parse(
      (fetchSpy.mock.calls[0]?.[1] as { body: string }).body,
    ) as { request: unknown };
    expect(body.request).toStrictEqual(request);
  });

  it('sends bigint values in the signature request as decimal strings', async () => {
    okEmpty();

    await sign({
      baseURL: 'https://cloud.example',
      token: 'token-1',
      clientNetId: 'local-1',
      nonce: '0xnonce',
      data: new Uint8Array([1]),
      shareEpoch: 1,
      request: {
        method: 'signTypedData',
        address: '0x1111111111111111111111111111111111111111',
        version: 'V4',
        data: { message: { salt: 123n } },
      } as unknown as MoneyAccountSignatureRequest,
    });

    const body = JSON.parse(
      (fetchSpy.mock.calls[0]?.[1] as { body: string }).body,
    ) as { request: { data: { message: { salt: unknown } } } };
    expect(body.request.data.message.salt).toBe('123');
  });

  it('returns mfa_required when the backend requires MFA', async () => {
    fetchSpy.mockResolvedValue({
      ok: false,
      statusText: 'Forbidden',
      text: jest
        .fn()
        .mockResolvedValue(
          JSON.stringify({ code: 'mfa_required', reason: 'stale config' }),
        ),
    } as never);

    expect(
      await sign({
        baseURL: 'https://cloud.example',
        token: 'token-1',
        clientNetId: 'local-1',
        nonce: '0xnonce',
        data: new Uint8Array([1]),
        shareEpoch: 1,
      }),
    ).toBe('mfa_required');
  });

  it('returns mfa_required from a successful response body', async () => {
    okJson({ code: 'mfa_required' });

    expect(
      await sign({
        baseURL: 'https://cloud.example',
        token: 'token-1',
        clientNetId: 'local-1',
        nonce: '0xnonce',
        data: new Uint8Array([1]),
        shareEpoch: 1,
      }),
    ).toBe('mfa_required');
  });

  it('throws when a sign error body is not mfa_required', async () => {
    fetchSpy.mockResolvedValue({
      ok: false,
      statusText: 'Forbidden',
      text: jest.fn().mockResolvedValue(JSON.stringify({ code: 'forbidden' })),
    } as never);

    await expect(
      sign({
        baseURL: 'https://cloud.example',
        token: 'token-1',
        clientNetId: 'local-1',
        nonce: '0xnonce',
        data: new Uint8Array([1]),
        shareEpoch: 1,
      }),
    ).rejects.toThrow('Failed to initialize cloud sign session: Forbidden');
  });

  it('throws when cloud sign initialization fails', async () => {
    fetchSpy.mockResolvedValue({
      ok: false,
      statusText: 'Server Error',
    } as never);

    await expect(
      sign({
        baseURL: 'https://cloud.example',
        token: 'token-1',
        clientNetId: 'local-1',
        nonce: '0xnonce',
        data: new Uint8Array([1]),
        shareEpoch: 1,
      }),
    ).rejects.toThrow('Failed to initialize cloud sign session: Server Error');
  });

  it('starts a cloud key rotation session', async () => {
    okEmpty();

    await rotateKeyShares({
      baseURL: 'https://cloud.example',
      token: 'token-1',
      clientNetId: 'local-1',
      nonce: '0xnonce',
      expectedActiveEpoch: 1,
    });

    const body = JSON.parse(
      (fetchSpy.mock.calls[0]?.[1] as { body: string }).body,
    ) as { expectedActiveEpoch: number };
    expect(body.expectedActiveEpoch).toBe(1);
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://cloud.example/rotate-key-shares',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('throws when cloud key rotation initialization fails', async () => {
    fetchSpy.mockResolvedValue({
      ok: false,
      statusText: 'Forbidden',
    } as never);

    await expect(
      rotateKeyShares({
        baseURL: 'https://cloud.example',
        token: 'token-1',
        clientNetId: 'local-1',
        nonce: '0xnonce',
        expectedActiveEpoch: 1,
      }),
    ).rejects.toThrow(
      'Failed to initialize cloud key rotation session: Forbidden',
    );
  });

  it('stores an encrypted key share backup for an epoch', async () => {
    okEmpty();
    const encryptedKeyShare = new Uint8Array([1, 2, 3]);

    await storeKeyShareBackup({
      baseURL: 'https://cloud.example',
      token: 'token-1',
      epoch: 2,
      attemptNonce: '0xnonce',
      encryptedKeyShare,
    });

    const init = fetchSpy.mock.calls[0]?.[1] as {
      body: string;
      headers: Record<string, string>;
    };
    expect(init.headers.Authorization).toBe('Bearer token-1');
    const body = JSON.parse(init.body) as {
      encryptedKeyShare: string;
      epoch: number;
      attemptNonce: string;
      token?: string;
    };
    expect(body.epoch).toBe(2);
    expect(body.attemptNonce).toBe('0xnonce');
    expect(body.encryptedKeyShare).toBe(bytesToBase64(encryptedKeyShare));
    expect(body.token).toBeUndefined();
  });

  it('throws when storing a key share backup fails', async () => {
    fetchSpy.mockResolvedValue({
      ok: false,
      statusText: 'Bad Request',
    } as never);

    await expect(
      storeKeyShareBackup({
        baseURL: 'https://cloud.example',
        token: 'token-1',
        epoch: 1,
        attemptNonce: '0xnonce',
        encryptedKeyShare: new Uint8Array([1]),
      }),
    ).rejects.toThrow('Failed to store key share backup: Bad Request');
  });

  it('checks key share epochs', async () => {
    okJson({
      latestShareEpoch: 2,
      latestBackupEpoch: 2,
      activeEpoch: 1,
    });

    expect(
      await checkKeyShare({
        baseURL: 'https://cloud.example',
        token: 'token-1',
      }),
    ).toStrictEqual({
      latestShareEpoch: 2,
      latestBackupEpoch: 2,
      activeEpoch: 1,
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      'https://cloud.example/check-key-share',
      expect.objectContaining({
        method: 'GET',
        headers: { Authorization: 'Bearer token-1' },
      }),
    );
  });

  it('returns the latest share public key with the epochs', async () => {
    okJson({
      latestShareEpoch: 1,
      latestBackupEpoch: 1,
      activeEpoch: 1,
      publicKey: '0x010203',
    });

    expect(
      await checkKeyShare({
        baseURL: 'https://cloud.example',
        token: 'token-1',
      }),
    ).toStrictEqual({
      latestShareEpoch: 1,
      latestBackupEpoch: 1,
      activeEpoch: 1,
      publicKey: '0x010203',
    });
  });

  it('rejects a public key that is not 0x-prefixed hex', async () => {
    okJson({ activeEpoch: 1, publicKey: '010203' });

    await expect(
      checkKeyShare({
        baseURL: 'https://cloud.example',
        token: 'token-1',
      }),
    ).rejects.toThrow(/^Failed to check key share: bad response format$/u);
  });

  it('rejects key share epoch metadata with the wrong shape', async () => {
    okJson({ activeEpoch: '1' });

    await expect(
      checkKeyShare({
        baseURL: 'https://cloud.example',
        token: 'token-1',
      }),
    ).rejects.toThrow(/^Failed to check key share: bad response format$/u);
  });

  it('throws when checking key share fails', async () => {
    fetchSpy.mockResolvedValue({
      ok: false,
      statusText: 'Not Found',
    } as never);

    await expect(
      checkKeyShare({
        baseURL: 'https://cloud.example',
        token: 'token-1',
      }),
    ).rejects.toThrow('Failed to check key share: Not Found');
  });

  it('sets the active epoch', async () => {
    okEmpty();

    await setActiveEpoch({
      baseURL: 'https://cloud.example',
      token: 'token-1',
      epoch: 2,
    });

    const body = JSON.parse(
      (fetchSpy.mock.calls[0]?.[1] as { body: string }).body,
    ) as { epoch: number };
    expect(body.epoch).toBe(2);
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://cloud.example/set-active-epoch',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('throws when setting the active epoch fails', async () => {
    fetchSpy.mockResolvedValue({
      ok: false,
      statusText: 'Conflict',
    } as never);

    await expect(
      setActiveEpoch({
        baseURL: 'https://cloud.example',
        token: 'token-1',
        epoch: 2,
      }),
    ).rejects.toThrow('Failed to set active epoch: Conflict');
  });

  it('loads an encrypted key share backup', async () => {
    const encryptedKeyShare = new Uint8Array([9, 8, 7]);
    okJson({
      encryptedKeyShare: bytesToBase64(encryptedKeyShare),
      epoch: 3,
    });

    expect(
      await loadKeyShareBackup({
        baseURL: 'https://cloud.example',
        token: 'token-1',
      }),
    ).toStrictEqual({
      encryptedKeyShare,
      epoch: 3,
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      'https://cloud.example/load-key-share-backup',
      expect.objectContaining({
        method: 'GET',
        headers: { Authorization: 'Bearer token-1' },
      }),
    );
  });

  it('rejects a key share backup response without including the body', async () => {
    okJson({ encryptedKeyShare: 'secret-ciphertext', epoch: 'nope' });

    await expect(
      loadKeyShareBackup({
        baseURL: 'https://cloud.example',
        token: 'token-1',
      }),
    ).rejects.toThrow(
      /^Failed to load key share backup: bad response format$/u,
    );
  });

  it('throws when loading a key share backup fails', async () => {
    fetchSpy.mockResolvedValue({
      ok: false,
      statusText: 'Unauthorized',
    } as never);

    await expect(
      loadKeyShareBackup({
        baseURL: 'https://cloud.example',
        token: 'token-1',
      }),
    ).rejects.toThrow('Failed to load key share backup: Unauthorized');
  });
});
