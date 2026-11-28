import { z } from 'zod';
import { emailSchema } from './auth.js';
import { roleSchema, type Role } from './enums.js';

export const WORKSPACE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const workspaceNameSchema = z
  .string()
  .trim()
  .min(2, 'Use at least 2 characters.')
  .max(80, 'Use at most 80 characters.');

export const workspaceSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'Use at least 3 characters.')
  .max(48, 'Use at most 48 characters.')
  .regex(WORKSPACE_SLUG_PATTERN, 'Use lowercase letters, numbers and single hyphens.');

export const createWorkspaceInputSchema = z.object({
  name: workspaceNameSchema,
  /** Derived from the name when omitted. */
  slug: workspaceSlugSchema.optional(),
});
export type CreateWorkspaceInput = z.input<typeof createWorkspaceInputSchema>;

export const updateWorkspaceInputSchema = z
  .object({ name: workspaceNameSchema.optional(), slug: workspaceSlugSchema.optional() })
  .refine((v) => v.name !== undefined || v.slug !== undefined, 'Nothing to update.');
export type UpdateWorkspaceInput = z.input<typeof updateWorkspaceInputSchema>;

export const inviteMemberInputSchema = z.object({
  email: emailSchema,
  role: roleSchema.default('MEMBER'),
});
export type InviteMemberInput = z.input<typeof inviteMemberInputSchema>;

export const updateMemberRoleInputSchema = z.object({ role: roleSchema });
export type UpdateMemberRoleInput = z.input<typeof updateMemberRoleInputSchema>;

export const invitationTokenInputSchema = z.object({ token: z.string().min(1).max(256) });
export type InvitationTokenInput = z.input<typeof invitationTokenInputSchema>;

/** A workspace as seen by one of its members; `role` is the caller's role. */
export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  role: Role;
  createdAt: string;
}

export interface WorkspaceDetail extends WorkspaceSummary {
  memberCount: number;
}

export interface WorkspaceMemberItem {
  /** Membership id (the pagination cursor). */
  id: string;
  userId: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  role: Role;
  joinedAt: string;
}

export interface InvitationItem {
  id: string;
  email: string;
  role: Role;
  expiresAt: string;
  createdAt: string;
  invitedBy: { id: string; name: string };
}

/** What an invitee sees before accepting. Safe to show before sign-in. */
export interface InvitationPreview {
  email: string;
  role: Role;
  expiresAt: string;
  workspace: { name: string; slug: string };
  invitedBy: { name: string };
}

export interface WorkspaceResponse {
  workspace: WorkspaceDetail;
}

export interface WorkspaceListResponse {
  items: WorkspaceSummary[];
}

export interface MemberResponse {
  member: WorkspaceMemberItem;
}

export interface InvitationResponse {
  invitation: InvitationItem;
}

export interface InvitationPreviewResponse {
  invitation: InvitationPreview;
}

export interface AcceptInvitationResponse {
  workspace: WorkspaceSummary;
}
