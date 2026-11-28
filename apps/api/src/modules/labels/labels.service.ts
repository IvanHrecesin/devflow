import type { LabelItem } from '@devflow/shared';
import { conflict, forbidden, notFound } from '../../lib/errors.js';
import { Prisma, type PrismaClient } from '../../lib/prisma.js';
import { canManageLabels } from '../workspaces/permissions.js';
import type { WorkspaceMembership } from '../workspaces/workspace-access.js';

/** Labels are a small, workspace-wide vocabulary; the cap keeps the list unpaginated. */
export const MAX_LABELS_PER_WORKSPACE = 100;

const labelSelect = {
  id: true,
  name: true,
  color: true,
  _count: { select: { tasks: true } },
} as const;
type LabelRow = Prisma.LabelGetPayload<{ select: typeof labelSelect }>;

const toItem = (row: LabelRow): LabelItem => ({
  id: row.id,
  name: row.name,
  color: row.color,
  taskCount: row._count.tasks,
});

const nameTaken = () => conflict('A label with that name already exists.');
const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

export type LabelService = ReturnType<typeof createLabelService>;

export function createLabelService({ prisma }: { prisma: PrismaClient }) {
  async function findOwned(workspaceId: string, labelId: string) {
    const label = await prisma.label.findFirst({
      where: { id: labelId, workspaceId },
      select: { id: true },
    });
    if (!label) throw notFound('Label');
    return label;
  }

  return {
    async list(workspaceId: string): Promise<LabelItem[]> {
      const rows = await prisma.label.findMany({
        where: { workspaceId },
        select: labelSelect,
        orderBy: { name: 'asc' },
      });
      return rows.map(toItem);
    },

    async create(membership: WorkspaceMembership, input: { name: string; color: string }) {
      const { workspaceId } = membership;
      const count = await prisma.label.count({ where: { workspaceId } });
      if (count >= MAX_LABELS_PER_WORKSPACE) {
        throw conflict(`A workspace can have at most ${MAX_LABELS_PER_WORKSPACE} labels.`);
      }
      try {
        return toItem(
          await prisma.label.create({ data: { workspaceId, ...input }, select: labelSelect }),
        );
      } catch (error) {
        if (isUniqueViolation(error)) throw nameTaken();
        throw error;
      }
    },

    async update(
      membership: WorkspaceMembership,
      labelId: string,
      input: { name?: string | undefined; color?: string | undefined },
    ) {
      if (!canManageLabels(membership.role)) throw forbidden();
      await findOwned(membership.workspaceId, labelId);
      try {
        return toItem(
          await prisma.label.update({
            where: { id: labelId },
            data: {
              ...(input.name !== undefined && { name: input.name }),
              ...(input.color !== undefined && { color: input.color }),
            },
            select: labelSelect,
          }),
        );
      } catch (error) {
        if (isUniqueViolation(error)) throw nameTaken();
        throw error;
      }
    },

    /** Removes the label from every task (cascade). */
    async remove(membership: WorkspaceMembership, labelId: string) {
      if (!canManageLabels(membership.role)) throw forbidden();
      await findOwned(membership.workspaceId, labelId);
      await prisma.label.delete({ where: { id: labelId } });
    },
  };
}
