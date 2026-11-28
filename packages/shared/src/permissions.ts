import type { Role } from './enums.js';

/**
 * Workspace permission rules in one place. The API enforces them on every
 * request; the web app uses the same functions only to hide controls the
 * caller could not use anyway.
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
 * Projects and tasks are visible to every workspace member. Editing a project
 * (and its team) is for admins and the project's own members; archiving is
 * admin-only (enforced on the route).
 */
export function canEditProject(role: Role, isProjectMember: boolean): boolean {
  return hasRoleAtLeast(role, 'ADMIN') || isProjectMember;
}

/** Any member may create and edit tasks; deleting is for the reporter or admins. */
export function canDeleteTask(role: Role, isReporter: boolean): boolean {
  return hasRoleAtLeast(role, 'ADMIN') || isReporter;
}

/** Any member may create labels; renaming and deleting affect everyone. */
export const canManageLabels = (role: Role) => hasRoleAtLeast(role, 'ADMIN');

/**
 * Whether `actor` may change the role of, or remove, a member whose current
 * role is `target`. Owners manage everyone; admins manage only members below
 * them. Leaving (acting on yourself) is handled separately.
 */
export function canManageMember(actor: Role, target: Role): boolean {
  return actor === 'OWNER' || RANK[actor] > RANK[target];
}
