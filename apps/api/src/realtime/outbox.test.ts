import { describe, expect, it, vi } from 'vitest';
import type { RealtimeHub } from './hub.js';
import { afterCommit } from './outbox.js';

function fakeHub() {
  return {
    bind: vi.fn(),
    toWorkspace: vi.fn(),
    toUsers: vi.fn(),
    revokeWorkspaceAccess: vi.fn(),
    closeWorkspace: vi.fn(),
    disconnectSession: vi.fn(),
    disconnectUser: vi.fn(),
  } satisfies RealtimeHub;
}

describe('afterCommit', () => {
  it('sends queued events only after the work succeeds', async () => {
    const hub = fakeHub();
    const result = await afterCommit(
      hub,
      () => undefined,
      async (outbox) => {
        outbox.toWorkspace('ws', 'project.changed', {
          workspaceId: 'ws',
          actorId: 'u',
          projectId: 'p',
        });
        outbox.notifications([{ id: 'n', userId: 'u2', workspaceId: 'ws' }]);
        expect(hub.toWorkspace).not.toHaveBeenCalled(); // still inside the "transaction"
        return 42;
      },
    );
    expect(result).toBe(42);
    expect(hub.toWorkspace).toHaveBeenCalledTimes(1);
    expect(hub.toUsers).toHaveBeenCalledWith(['u2'], 'notification.created', {
      workspaceId: 'ws',
      notificationId: 'n',
    });
  });

  it('drops everything when the work throws', async () => {
    const hub = fakeHub();
    const step = vi.fn();
    await expect(
      afterCommit(
        hub,
        () => undefined,
        async (outbox) => {
          outbox.toWorkspace('ws', 'project.changed', {
            workspaceId: 'ws',
            actorId: 'u',
            projectId: 'p',
          });
          outbox.then(step);
          await Promise.resolve();
          throw new Error('rolled back');
        },
      ),
    ).rejects.toThrow('rolled back');
    expect(hub.toWorkspace).not.toHaveBeenCalled();
    expect(step).not.toHaveBeenCalled();
  });

  it('reports failing steps without failing the request or skipping the rest', async () => {
    const hub = fakeHub();
    const errors: unknown[] = [];
    const later = vi.fn();
    await afterCommit(
      hub,
      (err) => errors.push(err),
      async (outbox) => {
        outbox.then(() => {
          throw new Error('disk full');
        });
        outbox.then(later);
        return Promise.resolve();
      },
    );
    expect(errors).toHaveLength(1);
    expect(later).toHaveBeenCalled();
  });
});
