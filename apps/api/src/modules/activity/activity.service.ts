import type { ActivityItem } from '@devflow/shared';
import { pageArgs, toPage, type PaginationQuery } from '../../lib/pagination.js';
import type { Prisma, PrismaClient } from '../../lib/prisma.js';
import { toUserRef, userRefSelect } from '../../lib/selects.js';

type JsonValue = Prisma.InputJsonValue | null;
export type FieldChanges = Record<string, { from: JsonValue; to: JsonValue }>;

/**
 * Field-by-field diff for UPDATED activities. Values are compared as JSON so
 * dates and arrays compare by content. Long text is recorded as "changed"
 * without its contents, keeping the feed small.
 */
export function diffFields(
  before: Record<string, JsonValue>,
  after: Record<string, JsonValue | undefined>,
  opaque: readonly string[] = [],
): FieldChanges {
  const changes: FieldChanges = {};
  for (const [field, to] of Object.entries(after)) {
    if (to === undefined) continue;
    const from = before[field] ?? null;
    if (JSON.stringify(from) === JSON.stringify(to)) continue;
    changes[field] = opaque.includes(field) ? { from: null, to: null } : { from, to };
  }
  return changes;
}

const activityInclude = { actor: { select: userRefSelect } } as const;
type ActivityRow = Prisma.ActivityGetPayload<{ include: typeof activityInclude }>;

function toItem(row: ActivityRow): ActivityItem {
  return {
    id: row.id,
    type: row.type,
    actor: toUserRef(row.actor),
    projectId: row.projectId,
    taskId: row.taskId,
    data: (row.data ?? {}) as Record<string, unknown>,
    createdAt: row.createdAt.toISOString(),
  };
}

export type ActivityService = ReturnType<typeof createActivityService>;

export function createActivityService({ prisma }: { prisma: PrismaClient }) {
  return {
    /** Newest first. Scoped to the workspace, so foreign ids just match nothing. */
    async list(
      workspaceId: string,
      filter: { projectId?: string | undefined; taskId?: string | undefined },
      page: PaginationQuery,
    ) {
      const rows = await prisma.activity.findMany({
        where: {
          workspaceId,
          ...(filter.projectId && { projectId: filter.projectId }),
          ...(filter.taskId && { taskId: filter.taskId }),
        },
        include: activityInclude,
        // createdAt first: imported or seeded rows can be backdated, so id
        // order is not always time order. id breaks ties for stable cursors.
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...pageArgs(page),
      });
      const { items, nextCursor } = toPage(rows, page.limit);
      return { items: items.map(toItem), nextCursor };
    },
  };
}
