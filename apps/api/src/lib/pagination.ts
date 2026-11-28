import type { Paginated } from '@devflow/shared';
import { z } from 'zod';

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

/**
 * Query-string schema for cursor pagination. Cursors are row ids (UUIDv7),
 * which are time-ordered, so `ORDER BY id` gives a stable, gap-free order
 * even while rows are inserted concurrently.
 */
export const paginationQuerySchema = z.object({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

/**
 * Prisma arguments for one page. Fetches one extra row to learn whether a
 * next page exists without a separate count query.
 */
export function pageArgs({ cursor, limit }: PaginationQuery) {
  return {
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  };
}

/** Trims the look-ahead row and derives the next cursor. */
export function toPage<T extends { id: string }>(rows: T[], limit: number): Paginated<T> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  return { items, nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null };
}
