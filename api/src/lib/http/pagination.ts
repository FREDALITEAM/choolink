import type { PaginationMeta } from "@/types/pagination.type";

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100; // hard ceiling: ?limit=999999 can never bypass pagination

/**
 * Parses page/limit into safe bounded integers and returns TypeORM skip/take values.
 * Invalid or missing input falls back to defaults instead of failing the request.
 */
export function parsePagination(raw: { page?: string | null; limit?: string | null }) {
  let page = parseInt(raw.page ?? "", 10);
  let limit = parseInt(raw.limit ?? "", 10);

  if (!Number.isInteger(page) || page < 1) page = DEFAULT_PAGE;
  if (!Number.isInteger(limit) || limit < 1) limit = DEFAULT_LIMIT;
  if (limit > MAX_LIMIT) limit = MAX_LIMIT;

  return { page, limit, skip: (page - 1) * limit, take: limit };
}

/** Convenience: read ?page & ?limit straight from the URL query. */
export function paginationFrom(query: URLSearchParams) {
  return parsePagination({ page: query.get("page"), limit: query.get("limit") });
}

export function buildPaginationMeta(total: number, page: number, limit: number): PaginationMeta {
  return { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) };
}
