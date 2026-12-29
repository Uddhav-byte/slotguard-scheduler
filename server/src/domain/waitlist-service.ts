import crypto from 'node:crypto';
import type { WaitlistEntry } from '../../../shared/types.js';
import { toIsoUtc } from '../../../shared/time.js';
import { runImmediateTransaction, type SqliteDb } from '../db/connection.js';
import { enqueueJob } from '../queue/job-repo.js';
import { NotFoundError } from './errors.js';

export function joinWaitlist(
  db: SqliteDb,
  params: { resourceId: string; userId: string; startTime: string; endTime: string },
  now: Date = new Date(),
): WaitlistEntry {
  const startIso = toIsoUtc(params.startTime);
  const endIso = toIsoUtc(params.endTime);
  const nowIso = toIsoUtc(now);

  return runImmediateTransaction(db, () => {
    const resource = db
      .prepare('SELECT id, name FROM resources WHERE id = ?')
      .get(params.resourceId) as { id: string; name: string } | undefined;
    if (!resource) {
      throw new NotFoundError(`Resource "${params.resourceId}" not found.`);
    }

    const existing = db
      .prepare(
        `SELECT id FROM waitlist_entries
         WHERE resource_id = ? AND user_id = ? AND start_time = ? AND end_time = ? AND status = 'waiting'`,
      )
      .get(params.resourceId, params.userId, startIso, endIso) as { id: string } | undefined;

    const entryId = existing?.id ?? `wl_${crypto.randomUUID().slice(0, 10)}`;
    if (!existing) {
      db.prepare(
        `INSERT INTO waitlist_entries (id, resource_id, user_id, start_time, end_time, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'waiting', ?)`,
      ).run(entryId, params.resourceId, params.userId, startIso, endIso, nowIso);
    }

    return getWaitlistEntryById(db, entryId);
  });
}

/**
 * Called inside the cancellation/reschedule transaction so waitlist
 * notification jobs are atomically committed when a slot opens up.
 */
export function notifyNextWaitlistEntry(
  db: SqliteDb,
  resourceId: string,
  startTime: string,
  endTime: string,
  nowIso: string = new Date().toISOString(),
): number {
  const waiting = db
    .prepare(
      `SELECT id, user_id, start_time, end_time
       FROM waitlist_entries
       WHERE resource_id = ?
         AND status = 'waiting'
         AND start_time < ?
         AND end_time > ?
       ORDER BY created_at ASC
       LIMIT 3`,
    )
    .all(resourceId, endTime, startTime) as Array<{
    id: string;
    user_id: string;
    start_time: string;
    end_time: string;
  }>;

  for (const entry of waiting) {
    db.prepare(
      `UPDATE waitlist_entries SET status = 'notified', notified_at = ? WHERE id = ?`,
    ).run(nowIso, entry.id);

    enqueueJob(db, {
      type: 'waitlist.notified',
      dedupeKey: `waitlist:${entry.id}:notified`,
      bookingId: null,
      payload: {
        waitlistId: entry.id,
        resourceId,
        userId: entry.user_id,
        startTime: entry.start_time,
        endTime: entry.end_time,
      },
      runAt: nowIso,
    });
  }

  return waiting.length;
}

export function getWaitlistEntryById(db: SqliteDb, id: string): WaitlistEntry {
  const row = db
    .prepare(
      `SELECT w.*, r.name AS resource_name, u.name AS user_name, u.email AS user_email
       FROM waitlist_entries w
       JOIN resources r ON r.id = w.resource_id
       JOIN users u ON u.id = w.user_id
       WHERE w.id = ?`,
    )
    .get(id) as
    | {
        id: string;
        resource_id: string;
        user_id: string;
        start_time: string;
        end_time: string;
        status: WaitlistEntry['status'];
        notified_at: string | null;
        created_at: string;
        resource_name: string;
        user_name: string;
        user_email: string;
      }
    | undefined;

  if (!row) throw new NotFoundError(`Waitlist entry "${id}" not found.`);
  return {
    id: row.id,
    resourceId: row.resource_id,
    userId: row.user_id,
    startTime: row.start_time,
    endTime: row.end_time,
    status: row.status,
    notifiedAt: row.notified_at,
    createdAt: row.created_at,
    resourceName: row.resource_name,
    userName: row.user_name,
    userEmail: row.user_email,
  };
}

export function listWaitlistEntries(db: SqliteDb, userId?: string): WaitlistEntry[] {
  const rows = (
    userId
      ? db
          .prepare(
            `SELECT w.*, r.name AS resource_name, u.name AS user_name, u.email AS user_email
             FROM waitlist_entries w
             JOIN resources r ON r.id = w.resource_id
             JOIN users u ON u.id = w.user_id
             WHERE w.user_id = ?
             ORDER BY w.created_at DESC`,
          )
          .all(userId)
      : db
          .prepare(
            `SELECT w.*, r.name AS resource_name, u.name AS user_name, u.email AS user_email
             FROM waitlist_entries w
             JOIN resources r ON r.id = w.resource_id
             JOIN users u ON u.id = w.user_id
             ORDER BY w.created_at DESC`,
          )
          .all()
  ) as Array<{
    id: string;
    resource_id: string;
    user_id: string;
    start_time: string;
    end_time: string;
    status: WaitlistEntry['status'];
    notified_at: string | null;
    created_at: string;
    resource_name: string;
    user_name: string;
    user_email: string;
  }>;

  return rows.map((row) => ({
    id: row.id,
    resourceId: row.resource_id,
    userId: row.user_id,
    startTime: row.start_time,
    endTime: row.end_time,
    status: row.status,
    notifiedAt: row.notified_at,
    createdAt: row.created_at,
    resourceName: row.resource_name,
    userName: row.user_name,
    userEmail: row.user_email,
  }));
}
