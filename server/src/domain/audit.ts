import crypto from 'node:crypto';
import type { SqliteDb } from '../db/connection.js';

export function recordBookingEvent(
  db: SqliteDb,
  bookingId: string,
  actorId: string | null,
  eventType: string,
  detail: Record<string, unknown> = {},
  createdAt: string = new Date().toISOString(),
): void {
  db.prepare(
    `INSERT INTO booking_events (id, booking_id, actor_id, event_type, detail_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    `evt_${crypto.randomUUID().slice(0, 12)}`,
    bookingId,
    actorId,
    eventType,
    JSON.stringify(detail),
    createdAt,
  );
}

export function recordConflictAttempt(
  db: SqliteDb,
  params: {
    resourceId: string;
    userId: string | null;
    requestedStart: string;
    requestedEnd: string;
    reason: string;
    source?: string;
    createdAt?: string;
  },
): void {
  db.prepare(
    `INSERT INTO conflict_attempts (id, resource_id, user_id, requested_start, requested_end, reason, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    `cfl_${crypto.randomUUID().slice(0, 12)}`,
    params.resourceId,
    params.userId,
    params.requestedStart,
    params.requestedEnd,
    params.reason,
    params.source ?? 'api',
    params.createdAt ?? new Date().toISOString(),
  );
}
