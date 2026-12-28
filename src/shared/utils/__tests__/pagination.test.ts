import { describe, expect, it } from 'vitest';
import { buildPagination, parsePagination } from '.././pagination';

describe('pagination helpers', () => {
  it('defaults to page 1 and limit 10', () => {
    expect(parsePagination(new URLSearchParams())).toEqual({ page: 1, limit: 10, skip: 0 });
  });

  it('clamps invalid page and limit values', () => {
    expect(parsePagination(new URLSearchParams('page=0&limit=999'))).toEqual({
      page: 1,
      limit: 100,
      skip: 0,
    });
    expect(parsePagination(new URLSearchParams('page=abc&limit=abc'))).toEqual({
      page: 1,
      limit: 10,
      skip: 0,
    });
  });

  it('computes skip and pagination metadata', () => {
    const { page, limit, skip } = parsePagination(new URLSearchParams('page=3&limit=25'));
    expect(skip).toBe(50);
    expect(buildPagination(page, limit, 51)).toEqual({
      page: 3,
      limit: 25,
      total: 51,
      totalPages: 3,
    });
    expect(buildPagination(1, 10, 0).totalPages).toBe(1);
  });
});
