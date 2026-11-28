import type { ServerEventName, ServerEventPayload } from '@devflow/shared';
import { announceNotifications } from '../modules/notifications/notify.js';
import type { RealtimeHub } from './hub.js';

/**
 * Side effects that must only happen once a transaction has committed:
 * real-time events and best-effort cleanup such as deleting stored files.
 * Queue them inside the transaction; `afterCommit` runs them on success
 * and drops them if the work throws.
 */
export class Outbox {
  private readonly pending: (() => void | Promise<void>)[] = [];

  constructor(private readonly hub: RealtimeHub) {}

  toWorkspace<E extends ServerEventName>(
    workspaceId: string,
    event: E,
    payload: ServerEventPayload<E>,
  ): void {
    this.pending.push(() => this.hub.toWorkspace(workspaceId, event, payload));
  }

  notifications(rows: readonly { id: string; userId: string; workspaceId: string }[]): void {
    if (rows.length > 0) this.pending.push(() => announceNotifications(this.hub, rows));
  }

  /** Any other post-commit step. Failures are reported to `onError`, never thrown. */
  then(step: () => void | Promise<void>): void {
    this.pending.push(step);
  }

  async flush(onError: (err: unknown) => void): Promise<void> {
    for (const step of this.pending) {
      try {
        await step();
      } catch (err) {
        onError(err);
      }
    }
  }
}

export async function afterCommit<T>(
  hub: RealtimeHub,
  onError: (err: unknown) => void,
  work: (outbox: Outbox) => Promise<T>,
): Promise<T> {
  const outbox = new Outbox(hub);
  const result = await work(outbox);
  await outbox.flush(onError);
  return result;
}
