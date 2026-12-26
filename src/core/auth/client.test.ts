import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from './client';

const storage = new Map<string, string>();
let href = 'http://localhost/kasir';

beforeEach(() => {
  storage.clear();
  href = 'http://localhost/kasir';
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, value); },
    removeItem: (key: string) => { storage.delete(key); },
  });
  vi.stubGlobal('window', {
    location: {
      origin: 'http://localhost',
      get href() { return href; },
      set href(value: string) { href = value; },
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('apiFetch session renewal', () => {
  it('refreshes once on 401, retries the request, and updates sessionInfo', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(401, { error: 'Unauthorized' }))
      .mockResolvedValueOnce(jsonResponse(200, {
        role: 'kasir',
        userId: 'u1',
        userName: 'Kasir',
        branchId: 'b1',
        tenantId: 't1',
        deviceId: 'd1',
        expiresAt: Date.now() + 8 * 60 * 60 * 1000,
      }))
      .mockResolvedValueOnce(jsonResponse(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await apiFetch('/api/products');

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[1][0])).toBe('/api/auth/refresh-session');
    expect(href).toBe('http://localhost/kasir');
    expect(JSON.parse(storage.get('sessionInfo') ?? '{}')).toMatchObject({
      role: 'kasir',
      userId: 'u1',
    });
  });

  it('redirects to login only after refresh fails', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(401, { error: 'Unauthorized' }))
      .mockResolvedValueOnce(jsonResponse(401, { error: 'Unauthorized' }));
    vi.stubGlobal('fetch', fetchMock);
    storage.set('sessionInfo', JSON.stringify({ role: 'kasir', expiresAt: Date.now() + 1000 }));

    const res = await apiFetch('/api/products');

    expect(res.status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(href).toBe('/masuk');
    expect(storage.has('sessionInfo')).toBe(false);
  });

  it('does not refresh or redirect on auth endpoint 401', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(401, { error: 'PIN salah' }));
    vi.stubGlobal('fetch', fetchMock);
    storage.set('sessionInfo', JSON.stringify({ role: 'kasir', expiresAt: Date.now() + 60_000 }));

    const res = await apiFetch('/api/auth/verify-admin-pin', { method: 'POST' });

    expect(res.status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(href).toBe('http://localhost/kasir');
    expect(storage.has('sessionInfo')).toBe(true);
  });
});
