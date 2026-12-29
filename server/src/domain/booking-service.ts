import crypto from 'node:crypto';
import type {
  Booking,
  BookingEvent,
  CancellationPolicy,
  CancellationPreview,
  User,
} from '../../../shared/types.js';
import {
  addMinutes,
  durationMinutes,
  intervalsOverlap,
  intervalsOverlapWithBuffer,
  toIsoUtc,
} from '../../../shared/time.js';
import { runImmediateTransaction, type SqliteDb } from '../db/connection.js';
import {
  cancelPendingJobsForBooking,
  enqueueBookingLifecycleJobs,
  enqueueJob,
} from '../queue/job-repo.js';
import { recordBookingEvent, recordConflictAttempt } from './audit.js';
import { evaluateCancellationPolicy } from './cancellation.js';
import { ConflictError, ForbiddenError, NotFoundError, PolicyViolationError } from './errors.js';
import { notifyNextWaitlistEntry } from './waitlist-service.js';

interface JoinedBookingRow {
  id: string;
  resource_id: string;
  user_id: string;
  title: string;
  notes: string;
  start_time: string;
  end_time: string;
  status: Booking['status'];
  price_cents: number;
  refund_cents: number;
  penalty_cents: number;
  cancellation_tier: Booking['cancellationTier'];
  cancellation_reason: string | null;
  cancelled_at: string | null;
  idempotency_key: string;
  version: number;
  created_at: string;
  updated_at: string;
  resource_name: string;
  resource_category: Booking['resourceCategory'];
  resource_location: string;
  user_name: string;
  user_email: string;
  policy_id: string;
  policy_name: string;
  policy_description: string;
  free_cancel_hours: number;
  late_cancel_hours: number;
  min_cancel_hours: number;
  late_fee_percent: number;
  no_show_fee_percent: number;
}

interface ResourceWithPolicyRow {
  id: string;
  name: string;
  active: number;
  buffer_minutes: number;
  slot_duration_minutes: number;
  open_hour: number;
  close_hour: number;
  price_cents: number;
  policy_id: string;
  policy_name: string;
  policy_description: string;
  free_cancel_hours: number;
  late_cancel_hours: number;
  min_cancel_hours: number;
  late_fee_percent: number;
  no_show_fee_percent: number;
}

function mapPolicyFromRow(row: {
  policy_id: string;
  policy_name: string;
  policy_description: string;
  free_cancel_hours: number;
  late_cancel_hours: number;
  min_cancel_hours: number;
  late_fee_percent: number;
  no_show_fee_percent: number;
}): CancellationPolicy {
  return {
    id: row.policy_id,
    name: row.policy_name,
    description: row.policy_description,
    freeCancelHours: row.free_cancel_hours,
    lateCancelHours: row.late_cancel_hours,
    minCancelHours: row.min_cancel_hours,
    lateFeePercent: row.late_fee_percent,
    noShowFeePercent: row.no_show_fee_percent,
  };
}

function mapBookingRow(row: JoinedBookingRow, now: Date = new Date()): Booking {
  const policy = mapPolicyFromRow(row);
  let cancellationPreview: CancellationPreview | undefined;
  if (row.status === 'confirmed') {
    cancellationPreview = evaluateCancellationPolicy(policy, row.price_cents, row.start_time, now);
  }
  return {
    id: row.id,
    resourceId: row.resource_id,
    userId: row.user_id,
    title: row.title,
    notes: row.notes,
    startTime: row.start_time,
    endTime: row.end_time,
    status: row.status,
    priceCents: row.price_cents,
    refundCents: row.refund_cents,
    penaltyCents: row.penalty_cents,
    cancellationTier: row.cancellation_tier,
    cancellationReason: row.cancellation_reason,
    cancelledAt: row.cancelled_at,
    idempotencyKey: row.idempotency_key,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    resourceName: row.resource_name,
    resourceCategory: row.resource_category,
    resourceLocation: row.resource_location,
    userName: row.user_name,
    userEmail: row.user_email,
    cancellationPreview,
  };
}

const BOOKING_SELECT = `
  SELECT
    b.*,
    r.name AS resource_name,
    r.category AS resource_category,
    r.location AS resource_location,
    u.name AS user_name,
    u.email AS user_email,
    p.id AS policy_id,
    p.name AS policy_name,
    p.description AS policy_description,
    p.free_cancel_hours,
    p.late_cancel_hours,
    p.min_cancel_hours,
    p.late_fee_percent,
    p.no_show_fee_percent
  FROM bookings b
  JOIN resources r ON r.id = b.resource_id
  JOIN users u ON u.id = b.user_id
  JOIN cancellation_policies p ON p.id = r.policy_id
`;

function getJoinedBooking(db: SqliteDb, id: string, now: Date = new Date()): Booking | null {
  const row = db.prepare(`${BOOKING_SELECT} WHERE b.id = ?`).get(id) as
    | JoinedBookingRow
    | undefined;
  return row ? mapBookingRow(row, now) : null;
}

function assertWithinOperatingHours(
  resource: ResourceWithPolicyRow,
  startIso: string,
  endIso: string,
): void {
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (end.getTime() <= start.getTime()) {
    throw new PolicyViolationError('INVALID_TIME_RANGE', 'End time must be after start time.');
  }
  const sameUtcDay =
    start.getUTCFullYear() === end.getUTCFullYear() &&
    start.getUTCMonth() === end.getUTCMonth() &&
    start.getUTCDate() === end.getUTCDate();
  if (!sameUtcDay && !(end.getUTCHours() === 0 && end.getUTCMinutes() === 0 && resource.close_hour === 24)) {
    throw new PolicyViolationError('MULTI_DAY_NOT_ALLOWED', 'Bookings must begin and end on the same UTC day.');
  }
  const startMinutes = start.getUTCHours() * 60 + start.getUTCMinutes();
  const endMinutes = sameUtcDay ? end.getUTCHours() * 60 + end.getUTCMinutes() : 1440;
  if (startMinutes < resource.open_hour * 60 || endMinutes > resource.close_hour * 60) {
    throw new PolicyViolationError(
      'OUTSIDE_OPERATING_HOURS',
      `${resource.name} operates from ${String(resource.open_hour).padStart(2, '0')}:00 to ${String(resource.close_hour).padStart(2, '0')}:00 UTC.`,
    );
  }
  const dur = durationMinutes(startIso, endIso);
  if (dur < 15 || dur > 240) {
    throw new PolicyViolationError('INVALID_DURATION', 'Booking duration must be between 15 and 240 minutes.');
  }
}

export interface CreateBookingInput {
  resourceId: string;
  userId: string;
  title: string;
  notes?: string;
  startTime: string;
  endTime: string;
  idempotencyKey?: string;
  source?: string;
}

export function createBookingAtomic(
  db: SqliteDb,
  input: CreateBookingInput,
  now: Date = new Date(),
): { booking: Booking; replayed: boolean } {
  const startIso = toIsoUtc(input.startTime);
  const endIso = toIsoUtc(input.endTime);
  const nowIso = toIsoUtc(now);
  const idempotencyKey = input.idempotencyKey ?? `idem_${crypto.randomUUID()}`;
  let pendingConflictLog: { reason: string } | null = null;

  try {
    const result = runImmediateTransaction(db, () => {
      // 1. Idempotency check inside the same write transaction
      const existing = db
        .prepare('SELECT id FROM bookings WHERE idempotency_key = ?')
        .get(idempotencyKey) as { id: string } | undefined;
      if (existing) {
        const replayedBooking = getJoinedBooking(db, existing.id, now);
        if (replayedBooking) {
          return { booking: replayedBooking, replayed: true };
        }
      }

      // 2. Verify resource is active
      const resource = db
        .prepare(
          `SELECT r.id, r.name, r.active, r.buffer_minutes, r.slot_duration_minutes,
                  r.open_hour, r.close_hour, r.price_cents,
                  p.id AS policy_id, p.name AS policy_name, p.description AS policy_description,
                  p.free_cancel_hours, p.late_cancel_hours, p.min_cancel_hours,
                  p.late_fee_percent, p.no_show_fee_percent
           FROM resources r
           JOIN cancellation_policies p ON p.id = r.policy_id
           WHERE r.id = ?`,
        )
        .get(input.resourceId) as ResourceWithPolicyRow | undefined;

      if (!resource) {
        throw new NotFoundError(`Resource "${input.resourceId}" not found.`);
      }
      if (!resource.active) {
        throw new PolicyViolationError('RESOURCE_INACTIVE', `${resource.name} is temporarily unavailable.`);
      }

      // 3. Operating hours & duration checks
      assertWithinOperatingHours(resource, startIso, endIso);

      // 4. Atomic overlap & buffer check across active bookings
      const searchStart = toIsoUtc(addMinutes(startIso, -Math.max(resource.buffer_minutes, 1)));
      const searchEnd = toIsoUtc(addMinutes(endIso, Math.max(resource.buffer_minutes, 1)));
      const candidates = db
        .prepare(
          `SELECT id, start_time, end_time
           FROM bookings
           WHERE resource_id = ?
             AND status IN ('confirmed', 'checked_in')
             AND start_time < ?
             AND end_time > ?`,
        )
        .all(resource.id, searchEnd, searchStart) as Array<{
        id: string;
        start_time: string;
        end_time: string;
      }>;

      for (const existingBooking of candidates) {
        if (intervalsOverlap(startIso, endIso, existingBooking.start_time, existingBooking.end_time)) {
          pendingConflictLog = { reason: 'SLOT_ALREADY_BOOKED' };
          throw new ConflictError(
            'SLOT_ALREADY_BOOKED',
            'This slot was just reserved or overlaps an existing booking.',
            { conflictingBookingId: existingBooking.id },
          );
        }
        if (
          resource.buffer_minutes > 0 &&
          intervalsOverlapWithBuffer(
            startIso,
            endIso,
            existingBooking.start_time,
            existingBooking.end_time,
            resource.buffer_minutes,
          )
        ) {
          pendingConflictLog = { reason: 'BUFFER_WINDOW_VIOLATION' };
          throw new ConflictError(
            'BUFFER_WINDOW_VIOLATION',
            `Requires a ${resource.buffer_minutes}-minute turnaround buffer between bookings.`,
            { conflictingBookingId: existingBooking.id, bufferMinutes: resource.buffer_minutes },
          );
        }
      }

      // 5. Insert booking (also protected by SQLite BEFORE INSERT overlap trigger)
      const bookingId = `bk_${crypto.randomUUID().slice(0, 10)}`;
      db.prepare(
        `INSERT INTO bookings (
          id, resource_id, user_id, title, notes, start_time, end_time, status,
          price_cents, refund_cents, penalty_cents, idempotency_key, version, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'confirmed', ?, 0, 0, ?, 1, ?, ?)`,
      ).run(
        bookingId,
        resource.id,
        input.userId,
        input.title,
        input.notes ?? '',
        startIso,
        endIso,
        resource.price_cents,
        idempotencyKey,
        nowIso,
        nowIso,
      );

      // 6. Audit event + transactional outbox jobs inside the exact same transaction
      recordBookingEvent(
        db,
        bookingId,
        input.userId,
        'booking.created',
        { startTime: startIso, endTime: endIso, priceCents: resource.price_cents, source: input.source ?? 'api' },
        nowIso,
      );

      enqueueBookingLifecycleJobs(db, {
        bookingId,
        startTime: startIso,
        now,
      });

      const created = getJoinedBooking(db, bookingId, now);
      if (!created) {
        throw new Error('Failed to retrieve newly created booking.');
      }
      return { booking: created, replayed: false };
    });

    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('BOOKING_OVERLAP_CONFLICT')) {
      recordConflictAttempt(db, {
        resourceId: input.resourceId,
        userId: input.userId,
        requestedStart: startIso,
        requestedEnd: endIso,
        reason: 'DB_TRIGGER_OVERLAP',
        source: input.source ?? 'api',
        createdAt: nowIso,
      });
      throw new ConflictError(
        'SLOT_ALREADY_BOOKED',
        'Database trigger rejected overlapping booking.',
      );
    }
    if (pendingConflictLog) {
      recordConflictAttempt(db, {
        resourceId: input.resourceId,
        userId: input.userId,
        requestedStart: startIso,
        requestedEnd: endIso,
        reason: pendingConflictLog.reason,
        source: input.source ?? 'api',
        createdAt: nowIso,
      });
    }
    throw err;
  }
}

export function cancelBookingAtomic(
  db: SqliteDb,
  params: {
    bookingId: string;
    actor: User;
    reason: string;
    adminOverride?: boolean;
  },
  now: Date = new Date(),
): { booking: Booking; preview: CancellationPreview; waitlistNotifiedCount: number } {
  const nowIso = toIsoUtc(now);

  return runImmediateTransaction(db, () => {
    const row = db.prepare(`${BOOKING_SELECT} WHERE b.id = ?`).get(params.bookingId) as
      | JoinedBookingRow
      | undefined;
    if (!row) {
      throw new NotFoundError(`Booking "${params.bookingId}" not found.`);
    }

    if (row.user_id !== params.actor.id && params.actor.role !== 'admin') {
      throw new ForbiddenError('Only the booking owner or an admin can cancel this booking.');
    }

    if (row.status !== 'confirmed') {
      throw new PolicyViolationError(
        'INVALID_STATUS_TRANSITION',
        `Cannot cancel booking in "${row.status}" status.`,
      );
    }

    const useOverride = Boolean(params.adminOverride && params.actor.role === 'admin');
    if (params.adminOverride && params.actor.role !== 'admin') {
      throw new ForbiddenError('Admin privileges are required to override cancellation rules.');
    }

    const policy = mapPolicyFromRow(row);
    const preview = evaluateCancellationPolicy(policy, row.price_cents, row.start_time, now, useOverride);

    if (!preview.allowed) {
      throw new PolicyViolationError('CANCELLATION_WINDOW_CLOSED', preview.explanation, {
        tier: preview.tier,
        hoursUntilStart: preview.hoursUntilStart,
        minCancelHours: policy.minCancelHours,
      });
    }

    db.prepare(
      `UPDATE bookings
       SET status = 'cancelled',
           refund_cents = ?,
           penalty_cents = ?,
           cancellation_tier = ?,
           cancellation_reason = ?,
           cancelled_at = ?,
           version = version + 1,
           updated_at = ?
       WHERE id = ?`,
    ).run(
      preview.refundCents,
      preview.penaltyCents,
      preview.tier,
      params.reason,
      nowIso,
      nowIso,
      row.id,
    );

    const cancelledReminders = cancelPendingJobsForBooking(db, row.id, [
      'booking.reminder_24h',
      'booking.reminder_1h',
    ], nowIso);

    enqueueJob(db, {
      type: 'booking.cancelled',
      dedupeKey: `${row.id}:cancelled:${row.version + 1}`,
      bookingId: row.id,
      payload: {
        bookingId: row.id,
        tier: preview.tier,
        refundCents: preview.refundCents,
        penaltyCents: preview.penaltyCents,
        reason: params.reason,
      },
      runAt: nowIso,
    });

    const notified = notifyNextWaitlistEntry(
      db,
      row.resource_id,
      row.start_time,
      row.end_time,
      nowIso,
    );

    recordBookingEvent(
      db,
      row.id,
      params.actor.id,
      'booking.cancelled',
      {
        tier: preview.tier,
        refundCents: preview.refundCents,
        penaltyCents: preview.penaltyCents,
        reason: params.reason,
        cancelledReminderJobs: cancelledReminders,
        waitlistNotifiedCount: notified,
      },
      nowIso,
    );

    const updated = getJoinedBooking(db, row.id, now)!;
    return { booking: updated, preview, waitlistNotifiedCount: notified };
  });
}

export function rescheduleBookingAtomic(
  db: SqliteDb,
  params: {
    bookingId: string;
    actor: User;
    newStartTime: string;
    newEndTime: string;
    reason?: string;
  },
  now: Date = new Date(),
): Booking {
  const newStartIso = toIsoUtc(params.newStartTime);
  const newEndIso = toIsoUtc(params.newEndTime);
  const nowIso = toIsoUtc(now);
  let pendingConflict: string | null = null;

  try {
    return runImmediateTransaction(db, () => {
      const row = db.prepare(`${BOOKING_SELECT} WHERE b.id = ?`).get(params.bookingId) as
        | JoinedBookingRow
        | undefined;
      if (!row) {
        throw new NotFoundError(`Booking "${params.bookingId}" not found.`);
      }
      if (row.user_id !== params.actor.id && params.actor.role !== 'admin') {
        throw new ForbiddenError('Only the booking owner or an admin can reschedule this booking.');
      }
      if (row.status !== 'confirmed') {
        throw new PolicyViolationError(
          'INVALID_STATUS_TRANSITION',
          `Only confirmed bookings can be rescheduled (current: ${row.status}).`,
        );
      }

      const resource = db
        .prepare(
          `SELECT r.id, r.name, r.active, r.buffer_minutes, r.slot_duration_minutes,
                  r.open_hour, r.close_hour, r.price_cents,
                  p.id AS policy_id, p.name AS policy_name, p.description AS policy_description,
                  p.free_cancel_hours, p.late_cancel_hours, p.min_cancel_hours,
                  p.late_fee_percent, p.no_show_fee_percent
           FROM resources r
           JOIN cancellation_policies p ON p.id = r.policy_id
           WHERE r.id = ?`,
        )
        .get(row.resource_id) as ResourceWithPolicyRow;

      assertWithinOperatingHours(resource, newStartIso, newEndIso);

      const searchStart = toIsoUtc(addMinutes(newStartIso, -Math.max(resource.buffer_minutes, 1)));
      const searchEnd = toIsoUtc(addMinutes(newEndIso, Math.max(resource.buffer_minutes, 1)));
      const others = db
        .prepare(
          `SELECT id, start_time, end_time FROM bookings
           WHERE resource_id = ?
             AND id <> ?
             AND status IN ('confirmed', 'checked_in')
             AND start_time < ?
             AND end_time > ?`,
        )
        .all(row.resource_id, row.id, searchEnd, searchStart) as Array<{
        id: string;
        start_time: string;
        end_time: string;
      }>;

      for (const other of others) {
        if (intervalsOverlap(newStartIso, newEndIso, other.start_time, other.end_time)) {
          pendingConflict = 'RESCHEDULE_OVERLAP';
          throw new ConflictError('SLOT_ALREADY_BOOKED', 'Target slot is already booked.');
        }
        if (
          resource.buffer_minutes > 0 &&
          intervalsOverlapWithBuffer(
            newStartIso,
            newEndIso,
            other.start_time,
            other.end_time,
            resource.buffer_minutes,
          )
        ) {
          pendingConflict = 'RESCHEDULE_BUFFER_CONFLICT';
          throw new ConflictError(
            'BUFFER_WINDOW_VIOLATION',
            `Target slot violates the ${resource.buffer_minutes}-minute turnaround buffer.`,
          );
        }
      }

      const oldStart = row.start_time;
      const oldEnd = row.end_time;
      const nextVersion = row.version + 1;

      db.prepare(
        `UPDATE bookings
         SET start_time = ?, end_time = ?, version = ?, updated_at = ?
         WHERE id = ?`,
      ).run(newStartIso, newEndIso, nextVersion, nowIso, row.id);

      // Cancel superseded reminder jobs & enqueue updated confirmation + reminders
      cancelPendingJobsForBooking(db, row.id, ['booking.reminder_24h', 'booking.reminder_1h'], nowIso);
      enqueueJob(db, {
        type: 'booking.rescheduled',
        dedupeKey: `${row.id}:rescheduled:v${nextVersion}`,
        bookingId: row.id,
        payload: { bookingId: row.id, oldStart, oldEnd, newStart: newStartIso, newEnd: newEndIso },
        runAt: nowIso,
      });
      enqueueBookingLifecycleJobs(db, {
        bookingId: row.id,
        startTime: newStartIso,
        now,
        includeConfirmation: false,
        versionSuffix: `v${nextVersion}`,
      });

      // Notify waitlist on the vacated old slot
      notifyNextWaitlistEntry(db, row.resource_id, oldStart, oldEnd, nowIso);

      recordBookingEvent(
        db,
        row.id,
        params.actor.id,
        'booking.rescheduled',
        { oldStart, oldEnd, newStart: newStartIso, newEnd: newEndIso, reason: params.reason ?? '' },
        nowIso,
      );

      return getJoinedBooking(db, row.id, now)!;
    });
  } catch (err) {
    if (pendingConflict) {
      recordConflictAttempt(db, {
        resourceId: db
          .prepare('SELECT resource_id FROM bookings WHERE id = ?')
          .get(params.bookingId)
          ? (
              db
                .prepare('SELECT resource_id FROM bookings WHERE id = ?')
                .get(params.bookingId) as { resource_id: string }
            ).resource_id
          : 'unknown',
        userId: params.actor.id,
        requestedStart: newStartIso,
        requestedEnd: newEndIso,
        reason: pendingConflict,
        source: 'reschedule',
        createdAt: nowIso,
      });
    }
    throw err;
  }
}

export function transitionBookingStatus(
  db: SqliteDb,
  params: {
    bookingId: string;
    actor: User;
    target: 'checked_in' | 'completed' | 'no_show';
  },
  now: Date = new Date(),
): Booking {
  const nowIso = toIsoUtc(now);
  return runImmediateTransaction(db, () => {
    const row = db.prepare(`${BOOKING_SELECT} WHERE b.id = ?`).get(params.bookingId) as
      | JoinedBookingRow
      | undefined;
    if (!row) {
      throw new NotFoundError(`Booking "${params.bookingId}" not found.`);
    }

    const allowed: Record<string, string[]> = {
      checked_in: ['confirmed'],
      completed: ['confirmed', 'checked_in'],
      no_show: ['confirmed'],
    };

    if (!allowed[params.target].includes(row.status)) {
      throw new PolicyViolationError(
        'INVALID_STATUS_TRANSITION',
        `Cannot transition from "${row.status}" to "${params.target}".`,
      );
    }

    let penaltyCents = row.penalty_cents;
    let refundCents = row.refund_cents;
    if (params.target === 'no_show') {
      if (params.actor.role !== 'admin') {
        throw new ForbiddenError('Only admins can mark a booking as no-show.');
      }
      penaltyCents = Math.round((row.price_cents * row.no_show_fee_percent) / 100);
      refundCents = Math.max(0, row.price_cents - penaltyCents);
      cancelPendingJobsForBooking(db, row.id, ['booking.reminder_24h', 'booking.reminder_1h'], nowIso);
    }

    db.prepare(
      `UPDATE bookings
       SET status = ?, penalty_cents = ?, refund_cents = ?, version = version + 1, updated_at = ?
       WHERE id = ?`,
    ).run(params.target, penaltyCents, refundCents, nowIso, row.id);

    recordBookingEvent(
      db,
      row.id,
      params.actor.id,
      `booking.${params.target}`,
      { previousStatus: row.status, penaltyCents, refundCents },
      nowIso,
    );

    return getJoinedBooking(db, row.id, now)!;
  });
}

export function listBookings(
  db: SqliteDb,
  filter: { userId?: string; resourceId?: string; status?: string },
  now: Date = new Date(),
): Booking[] {
  const clauses: string[] = [];
  const args: string[] = [];
  if (filter.userId) {
    clauses.push('b.user_id = ?');
    args.push(filter.userId);
  }
  if (filter.resourceId) {
    clauses.push('b.resource_id = ?');
    args.push(filter.resourceId);
  }
  if (filter.status) {
    clauses.push('b.status = ?');
    args.push(filter.status);
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(`${BOOKING_SELECT} ${where} ORDER BY b.start_time DESC LIMIT 200`)
    .all(...args) as unknown as JoinedBookingRow[];
  return rows.map((r) => mapBookingRow(r, now));
}

export function getBookingById(db: SqliteDb, id: string, now: Date = new Date()): Booking {
  const booking = getJoinedBooking(db, id, now);
  if (!booking) {
    throw new NotFoundError(`Booking "${id}" not found.`);
  }
  return booking;
}

export function getBookingEvents(db: SqliteDb, bookingId: string): BookingEvent[] {
  const rows = db
    .prepare(
      `SELECT e.id, e.booking_id, e.actor_id, u.name AS actor_name, e.event_type, e.detail_json, e.created_at
       FROM booking_events e
       LEFT JOIN users u ON u.id = e.actor_id
       WHERE e.booking_id = ?
       ORDER BY e.created_at ASC`,
    )
    .all(bookingId) as Array<{
    id: string;
    booking_id: string;
    actor_id: string | null;
    actor_name: string | null;
    event_type: string;
    detail_json: string;
    created_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    bookingId: r.booking_id,
    actorId: r.actor_id,
    actorName: r.actor_name,
    eventType: r.event_type,
    detail: JSON.parse(r.detail_json) as Record<string, unknown>,
    createdAt: r.created_at,
  }));
}
