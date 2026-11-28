import { loginInputSchema, registerInputSchema } from '@devflow/shared';
import { describe, expect, it } from 'vitest';

describe('auth input schemas', () => {
  it('normalises email and name', () => {
    expect(
      registerInputSchema.parse({
        name: '  Ada Lovelace ',
        email: '  Ada@Example.COM ',
        password: 'correct horse',
      }),
    ).toEqual({ name: 'Ada Lovelace', email: 'ada@example.com', password: 'correct horse' });
  });

  it.each([
    ['short password', { password: 'short' }],
    ['overlong password', { password: 'x'.repeat(129) }],
    ['invalid email', { email: 'not-an-email' }],
    ['blank name', { name: '   ' }],
  ])('rejects %s on registration', (_label, override) => {
    const input = { name: 'Ada', email: 'ada@example.com', password: 'correct horse', ...override };
    expect(registerInputSchema.safeParse(input).success).toBe(false);
  });

  it('accepts any non-empty password on login', () => {
    expect(loginInputSchema.safeParse({ email: 'a@b.co', password: 'x' }).success).toBe(true);
    expect(loginInputSchema.safeParse({ email: 'a@b.co', password: '' }).success).toBe(false);
  });
});
