import crypto from 'node:crypto';
import type { JobRecord, JobStatus, JobType } from '../../../shared/types.js';
import { addMinutes, toIsoUtc } from '../../../shared/time.js';
import { config } from '../config.js';
import type { SqliteDb } from '../db/connection.js';

export interface EnqueueJobInput {
  type: JobType;
  dedupeKey?: string | null;
  bookingId?: string | null;
  payload: Record<string, unknown>;
  runAt?: string;
  maxAttempts?: number;
}

export function mapJobRow(row: {
  id: string;
  type: JobType;
  dedupe_key: string | null;
  booking_id: string | null;
  payload_json: string;
  status: JobStatus;
  attempts: number;
  max_attempts: number;
  run_at: string;
  locked_at: string | null;
  locked_by: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}): JobRecord {
  return {
    id: row.id,
    type: row.type,
    dedupeKey: row.dedupe_key,
    bookingId: row.booking_id,
    payload: JSON.parse(row.payload_json) as Record<string, unknown>,
    status: row.status,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    runAt: row.run_at,
    lockedAt: row.locked_at,
    lockedBy: row.locked_by,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function enqueueJob(db: SqliteDb, input: EnqueueJobInput): string | null {
  const nowIso = new Date().toISOString();
  const id = `job_${crypto.randomUUID().slice(0, 10)}`;
  const result = db
    .prepare(
      `INSERT OR IGNORE INTO jobs
        (id, type, dedupe_key, booking_id, payload_json, status, attempts, max_attempts, run_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.type,
      input.dedupeKey ?? null,
      input.bookingId ?? null,
      JSON.stringify(input.payload),
      input.maxAttempts ?? config.jobMaxAttempts,
      input.runAt ?? nowIso,
      nowIso,
      nowIso,
    );
  return Number(result.changes) > 0 ? id : null;
}

export function enqueueBookingLifecycleJobs(
  db: SqliteDb,
  params: {
    bookingId: string;
    startTime: string;
    now: Date;
    includeConfirmation?: boolean;
    versionSuffix?: string;
  },
): void {
  const suffix = params.versionSuffix ? `:${params.versionSuffix}` : '';
  const nowIso = toIsoUtc(params.now);

  if (params.includeConfirmation !== false) {
    enqueueJob(db, {
      type: 'booking.confirmation',
      dedupeKey: `${params.bookingId}:confirmation${suffix}`,
      bookingId: params.bookingId,
      payload: { bookingId: params.bookingId },
      runAt: nowIso,
    });
  }

  const startMs = new Date(params.startTime).getTime();
  const rem24h = addMinutes(params.startTime, -config.reminderLeadMinutesLong);
  const rem1h = addMinutes(params.startTime, -config.reminderLeadMinutesShort);

  if (startMs > params.now.getTime()) {
    if (rem24h.getTime() > params.now.getTime()) {
      enqueueJob(db, {
        type: 'booking.reminder_24h',
        dedupeKey: `${params.bookingId}:reminder_24h${suffix}`,
        bookingId: params.bookingId,
        payload: { bookingId: params.bookingId },
        runAt: toIsoUtc(rem24h),
      });
    }
    if (rem1h.getTime() > params.now.getTime()) {
      enqueueJob(db, {
        type: 'booking.reminder_1h',
        dedupeKey: `${params.bookingId}:reminder_1h${suffix}`,
        bookingId: params.bookingId,
        payload: { bookingId: params.bookingId },
        runAt: toIsoUtc(rem1h),
      });
    }
  }
}

export function cancelPendingJobsForBooking(
  db: SqliteDb,
  bookingId: string,
  types: JobType[],
  nowIso: string = new Date().toISOString(),
): number {
  if (types.length === 0) return 0;
  const placeholders = types.map(() => '?').join(', ');
  const res = db
    .prepare(
      `UPDATE jobs
       SET status = 'cancelled', locked_at = NULL, locked_by = NULL, updated_at = ?
       WHERE booking_id = ?
         AND status IN ('pending', 'failed')
         AND type IN (${placeholders})`,
    )
    .run(nowIso, bookingId, ...types);
  return Number(res.changes);
}
