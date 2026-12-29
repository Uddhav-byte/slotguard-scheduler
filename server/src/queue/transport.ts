import crypto from 'node:crypto';
import type { SqliteDb } from '../db/connection.js';

export interface OutgoingEmail {
  jobId: string | null;
  bookingId: string | null;
  recipient: string;
  subject: string;
  bodyText: string;
  bodyHtml: string;
  template: string;
}

export interface EmailTransport {
  send(message: OutgoingEmail): Promise<{ messageId: string }>;
  setSimulateFailure(enabled: boolean): void;
  isSimulatingFailure(): boolean;
}

/**
 * Relational DB-backed email outbox sink. Stores every dispatched email so
 * developers and reviewers can inspect confirmations, reminders, and retry
 * behavior directly inside the web UI without external SMTP credentials.
 */
export function createOutboxTransport(db: SqliteDb, initialFailRate = 0): EmailTransport {
  let forceFail = false;

  return {
    setSimulateFailure(enabled: boolean) {
      forceFail = enabled;
    },
    isSimulatingFailure() {
      return forceFail;
    },
    async send(message: OutgoingEmail) {
      const shouldFail = forceFail || (initialFailRate > 0 && Math.random() < initialFailRate);
      const id = `eml_${crypto.randomUUID().slice(0, 10)}`;
      const nowIso = new Date().toISOString();

      if (shouldFail) {
        db.prepare(
          `INSERT INTO email_outbox (id, job_id, booking_id, recipient, subject, body_text, body_html, template, status, sent_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'simulated_failure', ?)`,
        ).run(
          id,
          message.jobId,
          message.bookingId,
          message.recipient,
          message.subject,
          message.bodyText,
          message.bodyHtml,
          message.template,
          nowIso,
        );
        throw new Error('SMTP_TRANSIENT_FAILURE: simulated upstream mailbox timeout (421).');
      }

      db.prepare(
        `INSERT INTO email_outbox (id, job_id, booking_id, recipient, subject, body_text, body_html, template, status, sent_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'sent', ?)`,
      ).run(
        id,
        message.jobId,
        message.bookingId,
        message.recipient,
        message.subject,
        message.bodyText,
        message.bodyHtml,
        message.template,
        nowIso,
      );

      return { messageId: id };
    },
  };
}
