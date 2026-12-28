import { describe, expect, it, vi } from 'vitest';

const { queryRaw } = vi.hoisted(() => ({ queryRaw: vi.fn() }));
vi.mock('@/core/db/prisma', () => ({ prisma: { $queryRaw: queryRaw } }));
vi.mock('@/core/observability/logger', () => ({
  reportError: vi.fn().mockResolvedValue(undefined),
}));

import { GET } from '.././route';

describe('GET /api/health', () => {
  it('returns ok when the database responds', async () => {
    queryRaw.mockResolvedValueOnce([{ '?column?': 1 }]);
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('ok');
    expect(body.db).toBe('ok');
  });

  it('returns 503 when the database check fails', async () => {
    queryRaw.mockRejectedValueOnce(new Error('db down'));
    const res = await GET();
    expect(res.status).toBe(503);
    expect((await res.json()).status).toBe('error');
  });
});
