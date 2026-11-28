import type { Mailer, MailMessage } from '../../src/lib/mailer.js';

/** Records outgoing mail instead of sending it. */
export class MemoryMailer implements Mailer {
  readonly sent: MailMessage[] = [];

  send(message: MailMessage): Promise<void> {
    this.sent.push(message);
    return Promise.resolve();
  }

  close(): void {}

  /** The most recent message to `to`, if any. */
  lastTo(to: string): MailMessage | undefined {
    return this.sent.findLast((m) => m.to === to);
  }
}
