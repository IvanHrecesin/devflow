import { z } from 'zod';

/** A calendar date, `YYYY-MM-DD`, that actually exists (no 2026-02-30). */
export const isoDateSchema = z.iso.date('Use the format YYYY-MM-DD.');

/** A user as shown next to tasks, comments and activity. */
export interface UserRef {
  id: string;
  name: string;
  avatarUrl: string | null;
}

/** Comma-separated or repeated query parameter → array (`?status=A,B` or `?status=A&status=B`). */
export function queryList<T extends z.ZodType>(item: T) {
  return z.preprocess((value: unknown): unknown[] | undefined => {
    if (value === undefined || value === '') return undefined;
    const values: unknown[] = Array.isArray(value) ? (value as unknown[]) : [value];
    return values
      .flatMap((v): unknown[] => (typeof v === 'string' ? v.split(',') : [v]))
      .map((p) => (typeof p === 'string' ? p.trim() : p))
      .filter((p) => p !== '');
  }, z.array(item).min(1).max(50).optional());
}

/** `?flag=true|false` → boolean. */
export const queryBoolean = z.enum(['true', 'false']).transform((v) => v === 'true');
