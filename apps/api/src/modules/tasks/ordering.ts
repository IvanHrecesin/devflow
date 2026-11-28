import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';

/**
 * Board order uses fractional-index keys: inserting between two tasks writes
 * one row instead of renumbering the column. Keys grow by about one character
 * each time the same gap is split, so once a key would exceed this length the
 * column is re-spaced (the column itself allows 64).
 */
export const MAX_POSITION_LENGTH = 48;

/** A key strictly between `before` and `after` (null = open end). */
export function keyBetween(before: string | null, after: string | null): string {
  return generateKeyBetween(before, after);
}

/** `count` evenly spaced, short keys in ascending order. */
export function evenlySpacedKeys(count: number): string[] {
  return generateNKeysBetween(null, null, count);
}

export function needsRebalance(key: string): boolean {
  return key.length > MAX_POSITION_LENGTH;
}
