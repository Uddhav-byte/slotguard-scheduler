import type { JobRecord } from '../../../shared/types.js';
import { runImmediateTransaction, type SqliteDb } from '../db/connection.js';
import { mapJobRow } from './job-repo.js';

/**
 * Exponential backoff with bounded jitter so retrying workers do not storm SMTP.
 */
export function computeBackoffMs(attempts: number, baseMs = 2_000, maxMs = 120_000): number {
  const exp = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempts - 1));
  const jitter = Math.floor(Math.random() * Math.min(500, exp * 0.2));
  return exp + jitter;
}

/**
 * Releases jobs stuck in 'processing' longer than lockTimeoutMs (e.g., after a crash).
 */
export function recoverStaleLocks(
  db: SqliteDb,
  lockTimeoutMs: number,
  now: Date = new Date(),
): number {
  const cutoffIso = new Date(now.getTime() - lockTimeoutMs).toISOString();
  const res = db
    .prepare(
      `UPDATE jobs
       SET status = 'failed',
           locked_at = NULL,
           locked_by = NULL,
           last_error = COALESCE(last_error, 'Worker lock expired before completion'),
           updated_at = ?
       WHERE status = 'processing' AND locked_at IS NOT NULL AND locked_at < ?`,
    )
    .run(now.toISOString(), cutoffIso);
  return Number(res.changes);
}

/**
 * Atomically claims up to `limit` due jobs inside an IMMEDIATE transaction.
 * Equivalent to Postgres SELECT ... FOR UPDATE SKIP LOCKED.
 */
export function claimDueJobs(
  db: SqliteDb,
  workerId: string,
  limit: number,
  now: Date = new Date(),
): JobRecord[] {
  const nowIso = now.toISOString();
  return runImmediateTransaction(db, () => {
    const due = db
      .prepare(
        `SELECT * FROM jobs
         WHERE status IN ('pending', 'failed')
           AND run_at <= ?
           AND attempts < max_attempts
         ORDER BY run_at ASC, created_at ASC
         LIMIT ?`,
      )
      .all(nowIso, limit) as Array<Parameters<typeof mapJobRow>[0]>;

    const updateStmt = db.prepare(
      `UPDATE jobs
       SET status = 'processing',
           attempts = attempts + 1,
           locked_at = ?,
           locked_by = ?,
           updated_at = ?
       WHERE id = ?`,
    );

    const claimed: JobRecord[] = [];
    for (const row of due) {
      updateStmt.run(nowIso, workerId, nowIso, row.id);
      claimed.push(
        mapJobRow({
          ...row,
          status: 'processing',
          attempts: row.attempts + 1,
          locked_at: nowIso,
          locked_by: workerId,
          updated_at: nowIso,
        }),
      );
    }
    return claimed;
  });
}

export function markJobCompleted(db: SqliteDb, jobId: string, now: Date = new Date()): void {
  db.prepare(
    `UPDATE jobs
     SET status = 'completed', locked_at = NULL, locked_by = NULL, last_error = NULL, updated_at = ?
     WHERE id = ?`,
  ).run(now.toISOString(), jobId);
}

export function markJobFailed(
  db: SqliteDb,
  job: JobRecord,
  errorMessage: string,
  options: { now?: Date; baseBackoffMs?: number } = {},
): 'failed' | 'dead' {
  const now = options.now ?? new Date();
  const isDead = job.attempts >= job.maxAttempts;
  const nextStatus: 'failed' | 'dead' = isDead ? 'dead' : 'failed';
  const nextRunAt = isDead
    ? job.runAt
    : new Date(now.getTime() + computeBackoffMs(job.attempts, options.baseBackoffMs)).toISOString();

  db.prepare(
    `UPDATE jobs
     SET status = ?,
         run_at = ?,
         locked_at = NULL,
         locked_by = NULL,
         last_error = ?,
         updated_at = ?
     WHERE id = ?`,
  ).run(nextStatus, nextRunAt, errorMessage, now.toISOString(), job.id);

  return nextStatus;
}
