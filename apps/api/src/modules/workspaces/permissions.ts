import type { Role } from '@devflow/shared';

/**
 * Workspace permission rules in one place. Routes enforce these on the
 * server; the web app may use the same rules only to hide controls.
 *
 *            view  edit ws  invite  manage members         delete ws
 *   OWNER     ✓      ✓        ✓     anyone, any role           ✓
 *   ADMIN     ✓      ✓        ✓     MEMBERs only; up to ADMIN  ✗
 *   MEMBER    ✓      ✗        ✗     ✗ (may leave)              ✗
 *
 * A workspace always keeps at least one OWNER (checked in the service,
 * under a lock, because it depends on the other members' roles).
 */

const RANK: Record<Role, number> = { OWNER: 3, ADMIN: 2, MEMBER: 1 };

export function hasRoleAtLeast(role: Role, minimum: Role): boolean {
  return RANK[role] >= RANK[minimum];
}

export const canEditWorkspace = (role: Role) => hasRoleAtLeast(role, 'ADMIN');
export const canDeleteWorkspace = (role: Role) => role === 'OWNER';
export const canManageInvitations = (role: Role) => hasRoleAtLeast(role, 'ADMIN');

/** Whether `actor` may hand out `role` (by invitation or role change). */
export function canGrantRole(actor: Role, role: Role): boolean {
  return actor === 'OWNER' || (actor === 'ADMIN' && role !== 'OWNER');
}

/**
 * Whether `actor` may change the role of, or remove, a member whose current
 * role is `target`. Owners manage everyone; admins manage only members below
 * them. Leaving (acting on yourself) is handled separately.
 */
export function canManageMember(actor: Role, target: Role): boolean {
  return actor === 'OWNER' || RANK[actor] > RANK[target];
}
