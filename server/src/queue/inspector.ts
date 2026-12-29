import type { JobRecord, JobStatus, OutboxEmail } from '../../../shared/types.js';
import type { SqliteDb } from '../db/connection.js';
import { NotFoundError } from '../domain/errors.js';
import { mapJobRow } from './job-repo.js';

export function getQueueHealth(db: SqliteDb): Record<JobStatus, number> {
  const counts: Record<JobStatus, number> = {
    pending: 0,
    processing: 0,
    completed: 0,
    failed: 0,
    dead: 0,
    cancelled: 0,
  };
  const rows = db
    .prepare('SELECT status, COUNT(*) AS count FROM jobs GROUP BY status')
    .all() as Array<{ status: JobStatus; count: number }>;
  for (const r of rows) {
    counts[r.status] = Number(r.count);
  }
  return counts;
}

export function listJobs(db: SqliteDb, status?: string, limit = 100): JobRecord[] {
  const rows = (
    status
      ? db
          .prepare('SELECT * FROM jobs WHERE status = ? ORDER BY updated_at DESC LIMIT ?')
          .all(status, limit)
      : db.prepare('SELECT * FROM jobs ORDER BY updated_at DESC LIMIT ?').all(limit)
  ) as Array<Parameters<typeof mapJobRow>[0]>;
  return rows.map(mapJobRow);
}

export function retryJobNow(db: SqliteDb, jobId: string): JobRecord {
  const existing = db.prepare('SELECT * FROM jobs WHERE id = ?').get(jobId) as
    | Parameters<typeof mapJobRow>[0]
    | undefined;
  if (!existing) {
    throw new NotFoundError(`Job "${jobId}" not found.`);
  }
  const nowIso = new Date().toISOString();
  db.prepare(
    `UPDATE jobs
     SET status = 'pending',
         attempts = CASE WHEN status = 'dead' THEN 0 ELSE attempts END,
         run_at = ?,
         locked_at = NULL,
         locked_by = NULL,
         last_error = NULL,
         updated_at = ?
     WHERE id = ?`,
  ).run(nowIso, nowIso, jobId);

  const updated = db.prepare('SELECT * FROM jobs WHERE id = ?').get(jobId) as Parameters<
    typeof mapJobRow
  >[0];
  return mapJobRow(updated);
}

export function listOutboxEmails(db: SqliteDb, limit = 60): OutboxEmail[] {
  const rows = db
    .prepare('SELECT * FROM email_outbox ORDER BY sent_at DESC LIMIT ?')
    .all(limit) as Array<{
    id: string;
    job_id: string | null;
    booking_id: string | null;
    recipient: string;
    subject: string;
    body_text: string;
    body_html: string;
    template: string;
    status: OutboxEmail['status'];
    sent_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    jobId: r.job_id,
    bookingId: r.booking_id,
    recipient: r.recipient,
    subject: r.subject,
    bodyText: r.body_text,
    bodyHtml: r.body_html,
    template: r.template,
    status: r.status,
    sentAt: r.sent_at,
  }));
}
