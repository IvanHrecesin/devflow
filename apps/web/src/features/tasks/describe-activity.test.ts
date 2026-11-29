import type { ActivityItem } from '@devflow/shared';
import { describe, expect, it } from 'vitest';
import { describeNotification } from '../notifications/describe-notification';
import { describeActivity } from './describe-activity';

const item = (type: ActivityItem['type'], data: Record<string, unknown>): ActivityItem => ({
  id: 'a1',
  type,
  actor: { id: 'u1', name: 'Ava', avatarUrl: null },
  projectId: 'p1',
  taskId: 't1',
  data,
  createdAt: '2026-11-29T10:00:00.000Z',
});

describe('describeActivity', () => {
  it.each<[string, ActivityItem, string]>([
    ['creation', item('TASK_CREATED', { key: 'WEB-1' }), 'created the task'],
    [
      'a move',
      item('TASK_MOVED', { key: 'WEB-1', from: 'TODO', to: 'DONE' }),
      'moved this task from To do to Done',
    ],
    [
      'a comment',
      item('COMMENT_ADDED', { key: 'WEB-1', excerpt: 'Looks good' }),
      'commented: “Looks good”',
    ],
    [
      'an attachment',
      item('ATTACHMENT_ADDED', { key: 'WEB-1', fileName: 'spec.pdf' }),
      'attached spec.pdf',
    ],
    [
      'several field changes',
      item('TASK_UPDATED', {
        key: 'WEB-1',
        changes: {
          priority: { from: 'LOW', to: 'URGENT' },
          assignee: { from: null, to: { id: 'u2', name: 'Priya' } },
          estimate: { from: 3, to: null },
          description: { from: null, to: null },
        },
      }),
      'changed priority from low to urgent, assigned it to Priya, removed the estimate, edited the description',
    ],
    [
      'label changes',
      item('TASK_UPDATED', { changes: { labels: { from: ['bug'], to: ['feature', 'docs'] } } }),
      'added the labels feature, docs and removed the label bug',
    ],
    [
      'a role change',
      item('MEMBER_ROLE_CHANGED', { name: 'Priya', to: 'ADMIN' }),
      'made Priya an admin',
    ],
    ['someone leaving', item('MEMBER_REMOVED', { name: 'Leo', left: true }), 'left the workspace'],
  ])('describes %s', (_label, activity, expected) => {
    expect(describeActivity(activity)).toBe(expected);
  });

  it('names the task in workspace-wide feeds', () => {
    expect(
      describeActivity(item('TASK_MOVED', { key: 'WEB-1', from: 'TODO', to: 'DONE' }), true),
    ).toBe('moved WEB-1 from To do to Done');
    expect(
      describeActivity(
        item('TASK_UPDATED', { key: 'WEB-1', changes: { title: { from: 'a', to: 'b' } } }),
        true,
      ),
    ).toBe('updated WEB-1: renamed it to “b”');
  });

  it('never prints [object Object] for odd data', () => {
    const odd = item('TASK_UPDATED', {
      changes: { estimate: { from: 1, to: { x: 1 } }, mystery: { from: 1, to: 2 } },
    });
    expect(describeActivity(odd)).not.toContain('[object');
  });
});

describe('describeNotification', () => {
  const base = {
    id: 'n1',
    workspaceId: 'w1',
    actor: { id: 'u1', name: 'Ava', avatarUrl: null },
    task: { id: 't1', key: 'WEB-3', title: 'Fix login' },
    readAt: null,
    createdAt: '2026-11-29T10:00:00.000Z',
  };
  it.each([
    [{ ...base, type: 'TASK_ASSIGNED' as const, data: {} }, 'assigned you WEB-3'],
    [{ ...base, type: 'TASK_COMMENTED' as const, data: { excerpt: 'hi' } }, 'commented on WEB-3'],
    [
      { ...base, type: 'TASK_STATUS_CHANGED' as const, data: { to: 'IN_REVIEW' } },
      'moved WEB-3 to In review',
    ],
    [
      { ...base, task: null, type: 'INVITATION_ACCEPTED' as const, data: {} },
      'accepted your invitation',
    ],
  ])('%#', (n, expected) => {
    expect(describeNotification(n)).toBe(expected);
  });
});
