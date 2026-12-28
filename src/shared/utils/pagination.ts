export const PAGE_SIZE_OPTIONS = [10, 25, 50] as const;
export type PageSize = (typeof PAGE_SIZE_OPTIONS)[number];
export const DEFAULT_PAGE_SIZE: PageSize = 10;

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/**
 * Parses page and limit query parameters with bounds and safe defaults.
 *
 * @param searchParams - Request query parameters.
 * @param defaultLimit - Fallback limit when absent or invalid.
 * @param maxLimit - Maximum allowed limit.
 * @returns Normalized page, limit, and skip.
 */
export function parsePagination(
  searchParams: URLSearchParams,
  defaultLimit: number = DEFAULT_PAGE_SIZE,
  maxLimit = 100,
): { page: number; limit: number; skip: number } {
  const parsedPage = Number.parseInt(searchParams.get('page') ?? '1', 10);
  const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
  const parsedLimit = Number.parseInt(searchParams.get('limit') ?? String(defaultLimit), 10);
  const limit =
    Number.isFinite(parsedLimit) && parsedLimit >= 1
      ? Math.min(parsedLimit, maxLimit)
      : defaultLimit;
  return { page, limit, skip: (page - 1) * limit };
}

/**
 * Builds pagination metadata from page, limit, and total row count.
 *
 * @param page - Current one-based page.
 * @param limit - Rows per page.
 * @param total - Total matching rows.
 * @returns Pagination metadata.
 */
export function buildPagination(page: number, limit: number, total: number): PaginationMeta {
  return {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}
