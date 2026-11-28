import { ROLES, type Role } from '@devflow/shared';
import { describe, expect, it } from 'vitest';
import {
  canDeleteWorkspace,
  canEditWorkspace,
  canGrantRole,
  canManageInvitations,
  canManageMember,
} from './permissions.js';
import { slugify } from './workspaces.service.js';

/** Every (actor, other) pair, so a new role cannot slip through untested. */
const pairs = ROLES.flatMap((a) => ROLES.map((b) => [a, b] as [Role, Role]));

describe('workspace permissions', () => {
  it('lets owners and admins edit, and only owners delete', () => {
    expect(ROLES.filter(canEditWorkspace)).toEqual(['OWNER', 'ADMIN']);
    expect(ROLES.filter(canManageInvitations)).toEqual(['OWNER', 'ADMIN']);
    expect(ROLES.filter(canDeleteWorkspace)).toEqual(['OWNER']);
  });

  it.each(pairs)('canGrantRole(%s, %s)', (actor, role) => {
    const expected = actor === 'OWNER' || (actor === 'ADMIN' && role !== 'OWNER');
    expect(canGrantRole(actor, role)).toBe(expected);
  });

  it.each(pairs)('canManageMember(%s, %s)', (actor, target) => {
    const expected = actor === 'OWNER' || (actor === 'ADMIN' && target === 'MEMBER');
    expect(canManageMember(actor, target)).toBe(expected);
  });
});

describe('slugify', () => {
  it.each([
    ['Acme Product', 'acme-product'],
    ['  Ünïcödé — Team!! ', 'unicode-team'],
    ['A', 'workspace'],
    ['日本', 'workspace'],
    ['x'.repeat(60), 'x'.repeat(40)],
    // Cut at 40 lands on a hyphen, which is then trimmed.
    ['abc-'.repeat(11), 'abc-'.repeat(10).slice(0, 39)],
  ])('%j → %j', (input, expected) => {
    expect(slugify(input)).toBe(expected);
  });
});
