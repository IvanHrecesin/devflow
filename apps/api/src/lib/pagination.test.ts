import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  pageArgs,
  paginationQuerySchema,
  toPage,
} from './pagination.js';

const CURSOR = '01936f6e-7b1a-7c00-8000-000000000001';

describe('paginationQuerySchema', () => {
  it('defaults the page size', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ limit: DEFAULT_PAGE_SIZE });
  });

  it('coerces limit from the query string', () => {
    expect(paginationQuerySchema.parse({ limit: '10', cursor: CURSOR })).toEqual({
      limit: 10,
      cursor: CURSOR,
    });
  });

  it.each([['0'], [String(MAX_PAGE_SIZE + 1)], ['abc'], ['2.5']])('rejects limit %s', (limit) => {
    expect(paginationQuerySchema.safeParse({ limit }).success).toBe(false);
  });

  it('rejects a cursor that is not a uuid', () => {
    expect(paginationQuerySchema.safeParse({ cursor: "1' OR 1=1" }).success).toBe(false);
  });
});

describe('pageArgs', () => {
  it('fetches one extra row on the first page', () => {
    expect(pageArgs({ limit: 10 })).toEqual({ take: 11 });
  });

  it('starts after the cursor row on later pages', () => {
    expect(pageArgs({ limit: 10, cursor: CURSOR })).toEqual({
      take: 11,
      cursor: { id: CURSOR },
      skip: 1,
    });
  });
});

describe('toPage', () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `id-${i + 1}` }));

  it('returns a next cursor when the look-ahead row exists', () => {
    expect(toPage(rows(4), 3)).toEqual({ items: rows(3), nextCursor: 'id-3' });
  });

  it('returns no cursor on the last page', () => {
    expect(toPage(rows(3), 3)).toEqual({ items: rows(3), nextCursor: null });
    expect(toPage([], 3)).toEqual({ items: [], nextCursor: null });
  });
});
