import type { SqliteDb } from '../db/connection.js';

/**
 * Pulls future pending reminder jobs into "due now" so admins/reviewers can
 * immediately demonstrate end-to-end reminder dispatch without waiting 24 hours.
 */
export function fastForwardPendingReminders(db: SqliteDb, now: Date = new Date()): number {
  const nowIso = now.toISOString();
  const res = db
    .prepare(
      `UPDATE jobs
       SET run_at = ?, updated_at = ?
       WHERE status = 'pending'
         AND type IN ('booking.reminder_24h', 'booking.reminder_1h')
         AND run_at > ?`,
    )
    .run(nowIso, nowIso, nowIso);
  return Number(res.changes);
}
