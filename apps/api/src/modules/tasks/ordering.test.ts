import { describe, expect, it } from 'vitest';
import { evenlySpacedKeys, keyBetween, MAX_POSITION_LENGTH, needsRebalance } from './ordering.js';

/** Byte-order comparison, as the database's COLLATE "C" does. */
const bytewise = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

describe('board ordering keys', () => {
  it('produces keys strictly between their neighbours', () => {
    const keys = evenlySpacedKeys(5);
    expect([...keys].sort(bytewise)).toEqual(keys);
    for (let i = 0; i + 1 < keys.length; i++) {
      const mid = keyBetween(keys[i] ?? null, keys[i + 1] ?? null);
      expect(bytewise(keys[i] ?? '', mid)).toBe(-1);
      expect(bytewise(mid, keys[i + 1] ?? '')).toBe(-1);
    }
  });

  it('extends at both open ends', () => {
    expect(bytewise(keyBetween(null, 'a0'), 'a0')).toBe(-1);
    expect(bytewise('a0', keyBetween('a0', null))).toBe(-1);
  });

  it('flags keys past the length budget', () => {
    expect(needsRebalance('a'.repeat(MAX_POSITION_LENGTH))).toBe(false);
    expect(needsRebalance('a'.repeat(MAX_POSITION_LENGTH + 1))).toBe(true);
  });
});
