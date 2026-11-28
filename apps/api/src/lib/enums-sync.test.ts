import {
  ACTIVITY_TYPES,
  PRIORITIES,
  PROJECT_STATUSES,
  ROLES,
  TASK_STATUSES,
} from '@devflow/shared';
import { describe, expect, it } from 'vitest';
import {
  ActivityType,
  Priority,
  ProjectStatus,
  Role,
  TaskStatus,
} from '../generated/prisma/enums.js';

// The web app only sees @devflow/shared; the database only sees Prisma enums.
// If they drift, the API would accept or emit values the other side rejects.
describe('shared enums match the Prisma schema', () => {
  it.each([
    ['Role', ROLES, Role],
    ['TaskStatus', TASK_STATUSES, TaskStatus],
    ['Priority', PRIORITIES, Priority],
    ['ProjectStatus', PROJECT_STATUSES, ProjectStatus],
    ['ActivityType', ACTIVITY_TYPES, ActivityType],
  ] as const)('%s', (_name, shared, prisma) => {
    expect([...shared]).toEqual(Object.values(prisma));
  });
});
