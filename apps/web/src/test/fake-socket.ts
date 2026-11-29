import type { ServerEventName, ServerEventPayload } from '@devflow/shared';

type Handler = (...args: unknown[]) => void;

/**
 * Stands in for the Socket.IO client in tests (see setup.ts). Records what
 * the app sends and lets a test play server events.
 */
class FakeSocket {
  connected = true;
  readonly sent: { event: string; payload: unknown }[] = [];
  private handlers = new Map<string, Set<Handler>>();

  on(event: string, handler: Handler) {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(handler);
    return this;
  }

  off(event: string, handler: Handler) {
    this.handlers.get(event)?.delete(handler);
    return this;
  }

  emit(event: string, payload?: unknown, ack?: (result: unknown) => void) {
    this.sent.push({ event, payload });
    ack?.({ ok: true });
    return this;
  }

  connect() {
    this.connected = true;
    return this;
  }

  disconnect() {
    this.connected = false;
    return this;
  }

  /** Delivers a server event to every listener, like a real push. */
  serverEmit<E extends ServerEventName>(event: E, payload: ServerEventPayload<E>) {
    for (const handler of this.handlers.get(event) ?? []) handler(payload);
  }

  reset() {
    this.handlers.clear();
    this.sent.length = 0;
    this.connected = true;
  }
}

export const fakeSocket = new FakeSocket();
