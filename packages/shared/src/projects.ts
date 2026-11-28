import { z } from 'zod';
import { isoDateSchema, type UserRef } from './common.js';
import { projectStatusSchema, type ProjectStatus } from './enums.js';

export const PROJECT_KEY_PATTERN = /^[A-Z][A-Z0-9]{1,5}$/;

const projectFields = {
  name: z.string().trim().min(1, 'Name is required.').max(100, 'Use at most 100 characters.'),
  description: z.string().trim().max(5000, 'Use at most 5000 characters.').nullable(),
  status: projectStatusSchema,
  startDate: isoDateSchema.nullable(),
  targetDate: isoDateSchema.nullable(),
};

const datesOrdered = (v: { startDate?: string | null; targetDate?: string | null }) =>
  !v.startDate || !v.targetDate || v.targetDate >= v.startDate;
const datesMessage = {
  message: 'Target date must not be before the start date.',
  path: ['targetDate'],
};

export const createProjectInputSchema = z
  .object({
    /** Prefix for task ids (WEB → WEB-12). Fixed after creation. */
    key: z
      .string()
      .trim()
      .toUpperCase()
      .regex(PROJECT_KEY_PATTERN, 'Use 2–6 letters or digits, starting with a letter.'),
    name: projectFields.name,
    description: projectFields.description.optional(),
    status: projectFields.status.default('ACTIVE'),
    startDate: projectFields.startDate.optional(),
    targetDate: projectFields.targetDate.optional(),
    /** Extra project members; the creator is always added. */
    memberIds: z.array(z.uuid()).max(100).default([]),
  })
  .refine(datesOrdered, datesMessage);
export type CreateProjectInput = z.input<typeof createProjectInputSchema>;

export const updateProjectInputSchema = z
  .object({
    name: projectFields.name.optional(),
    description: projectFields.description.optional(),
    status: projectFields.status.optional(),
    startDate: projectFields.startDate.optional(),
    targetDate: projectFields.targetDate.optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nothing to update.')
  .refine(datesOrdered, datesMessage);
export type UpdateProjectInput = z.input<typeof updateProjectInputSchema>;

export const addProjectMemberInputSchema = z.object({ userId: z.uuid() });

export const projectListQuerySchema = z.object({
  archived: z.enum(['false', 'true', 'all']).default('false'),
});

export interface ProjectTaskCounts {
  total: number;
  done: number;
  /** Not done and due before today (UTC). */
  overdue: number;
}

export interface ProjectItem {
  id: string;
  key: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  startDate: string | null;
  targetDate: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: UserRef;
  memberCount: number;
  /** Whether the caller is on the project team. */
  isMember: boolean;
  taskCounts: ProjectTaskCounts;
}

export interface ProjectResponse {
  project: ProjectItem;
}

export interface ProjectMemberItem extends UserRef {
  email: string;
  addedAt: string;
}
