import type { ActivityItem, Priority, Role, TaskStatus } from '@devflow/shared';
import { PRIORITY_LABELS, STATUS_LABELS, formatDue } from './task-meta';

type Data = Record<string, unknown>;

const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const nameOf = (value: unknown): string | null =>
  value && typeof value === 'object' && 'name' in value && typeof value.name === 'string'
    ? value.name
    : null;
const statusLabel = (value: unknown) => STATUS_LABELS[value as TaskStatus] ?? String(value);
const priorityLabel = (value: unknown) =>
  (PRIORITY_LABELS[value as Priority] ?? String(value)).toLowerCase();
const roleLabel = (value: unknown) => String(value).toLowerCase() as Lowercase<Role>;

function describeChange(field: string, change: { from: unknown; to: unknown }): string {
  const { from, to } = change;
  switch (field) {
    case 'title':
      return `renamed it to “${str(to) ?? ''}”`;
    case 'description':
      return 'edited the description';
    case 'priority':
      return `changed priority from ${priorityLabel(from)} to ${priorityLabel(to)}`;
    case 'assignee':
      return to ? `assigned it to ${nameOf(to) ?? 'someone'}` : 'removed the assignee';
    case 'dueDate':
      return str(to) ? `set the due date to ${formatDue(str(to) ?? '')}` : 'removed the due date';
    case 'estimate':
      return typeof to === 'number' ? `set the estimate to ${to} pt` : 'removed the estimate';
    case 'labels': {
      const before = new Set(Array.isArray(from) ? (from as string[]) : []);
      const after = new Set(Array.isArray(to) ? (to as string[]) : []);
      const added = [...after].filter((l) => !before.has(l));
      const removed = [...before].filter((l) => !after.has(l));
      const label = (n: number) => (n === 1 ? 'label' : 'labels');
      const parts = [
        added.length > 0 ? `added the ${label(added.length)} ${added.join(', ')}` : null,
        removed.length > 0 ? `removed the ${label(removed.length)} ${removed.join(', ')}` : null,
      ].filter((p): p is string => p !== null);
      return parts.length > 0 ? parts.join(' and ') : 'changed the labels';
    }
    case 'name':
      return `renamed the project to “${str(to) ?? ''}”`;
    case 'status':
      return `set the project status to ${String(to).toLowerCase().replace('_', ' ')}`;
    case 'startDate':
    case 'targetDate':
      return `changed the ${field === 'startDate' ? 'start' : 'target'} date`;
    default:
      return `changed ${field}`;
  }
}

/**
 * One activity entry as a sentence fragment after the actor's name, e.g.
 * "moved WEB-12 from To do to Done". `withTask` names the task (for
 * workspace-wide feeds); inside a task's own history it is left out.
 */
export function describeActivity(item: ActivityItem, withTask = false): string {
  const data = item.data as Data;
  const key = str(data.key);
  const subject = withTask && key ? key : 'this task';
  switch (item.type) {
    case 'TASK_CREATED':
      return withTask && key ? `created ${key}` : 'created the task';
    case 'TASK_UPDATED': {
      const changes = (data.changes ?? {}) as Record<string, { from: unknown; to: unknown }>;
      const parts = Object.entries(changes).map(([field, change]) => describeChange(field, change));
      const text = parts.length > 0 ? parts.join(', ') : 'made changes';
      return withTask && key ? `updated ${key}: ${text}` : text;
    }
    case 'TASK_MOVED':
      return `moved ${subject} from ${statusLabel(data.from)} to ${statusLabel(data.to)}`;
    case 'TASK_DELETED':
      return `deleted ${key ?? 'a task'}${str(data.title) ? ` “${str(data.title) ?? ''}”` : ''}`;
    case 'COMMENT_ADDED':
      return `commented${withTask && key ? ` on ${key}` : ''}: “${str(data.excerpt) ?? ''}”`;
    case 'ATTACHMENT_ADDED':
      return `attached ${str(data.fileName) ?? 'a file'}${withTask && key ? ` to ${key}` : ''}`;
    case 'PROJECT_CREATED':
      return `created the project ${str(data.name) ?? ''}`.trim();
    case 'PROJECT_UPDATED': {
      const changes = (data.changes ?? {}) as Record<string, { from: unknown; to: unknown }>;
      const parts = Object.entries(changes).map(([field, change]) =>
        field === 'description' ? 'edited the project description' : describeChange(field, change),
      );
      return parts.length > 0 ? parts.join(', ') : 'updated a project';
    }
    case 'PROJECT_ARCHIVED':
      return `archived the project ${str(data.name) ?? ''}`.trim();
    case 'PROJECT_UNARCHIVED':
      return `restored the project ${str(data.name) ?? ''}`.trim();
    case 'MEMBER_JOINED':
      return 'joined the workspace';
    case 'MEMBER_ROLE_CHANGED':
      return `made ${str(data.name) ?? 'someone'} ${/^[aeiou]/.test(roleLabel(data.to)) ? 'an' : 'a'} ${roleLabel(data.to)}`;
    case 'MEMBER_REMOVED':
      return data.left === true ? 'left the workspace' : `removed ${str(data.name) ?? 'someone'}`;
  }
}
