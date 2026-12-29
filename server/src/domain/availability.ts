import type { SlotAvailability } from '../../../shared/types.js';
import {
  addMinutes,
  dayStartUtc,
  formatUtcTimeRange,
  intervalsOverlap,
  intervalsOverlapWithBuffer,
  toIsoUtc,
} from '../../../shared/time.js';
import type { SqliteDb } from '../db/connection.js';
import { NotFoundError } from './errors.js';

interface ResourceRow {
  id: string;
  slot_duration_minutes: number;
  buffer_minutes: number;
  open_hour: number;
  close_hour: number;
  active: number;
}

interface ActiveBookingRow {
  id: string;
  start_time: string;
  end_time: string;
  user_name: string;
}

export function getResourceAvailabilityForDate(
  db: SqliteDb,
  resourceId: string,
  dateKey: string,
  now: Date = new Date(),
): SlotAvailability[] {
  const resource = db
    .prepare(
      `SELECT id, slot_duration_minutes, buffer_minutes, open_hour, close_hour, active
       FROM resources WHERE id = ?`,
    )
    .get(resourceId) as ResourceRow | undefined;

  if (!resource) {
    throw new NotFoundError(`Resource "${resourceId}" not found.`);
  }

  const base = dayStartUtc(dateKey);
  const dayStart = addMinutes(base, resource.open_hour * 60);
  const dayEnd = addMinutes(base, resource.close_hour * 60);

  const activeBookings = db
    .prepare(
      `SELECT b.id, b.start_time, b.end_time, u.name as user_name
       FROM bookings b
       JOIN users u ON u.id = b.user_id
       WHERE b.resource_id = ?
         AND b.status IN ('confirmed', 'checked_in')
         AND b.start_time < ?
         AND b.end_time > ?
       ORDER BY b.start_time ASC`,
    )
    .all(resourceId, toIsoUtc(dayEnd), toIsoUtc(dayStart)) as unknown as ActiveBookingRow[];

  const slots: SlotAvailability[] = [];
  const stepMinutes = resource.slot_duration_minutes + resource.buffer_minutes;
  let cursor = dayStart;

  while (addMinutes(cursor, resource.slot_duration_minutes).getTime() <= dayEnd.getTime()) {
    const slotEnd = addMinutes(cursor, resource.slot_duration_minutes);
    const startIso = toIsoUtc(cursor);
    const endIso = toIsoUtc(slotEnd);

    const directHit = activeBookings.find((b) =>
      intervalsOverlap(startIso, endIso, b.start_time, b.end_time),
    );
    const bufferHit =
      !directHit && resource.buffer_minutes > 0
        ? activeBookings.find((b) =>
            intervalsOverlapWithBuffer(
              startIso,
              endIso,
              b.start_time,
              b.end_time,
              resource.buffer_minutes,
            ),
          )
        : undefined;

    let status: SlotAvailability['status'] = 'available';
    if (directHit) {
      status = 'booked';
    } else if (bufferHit) {
      status = 'buffer';
    } else if (cursor.getTime() <= now.getTime()) {
      status = 'past';
    }

    slots.push({
      startTime: startIso,
      endTime: endIso,
      label: formatUtcTimeRange(startIso, endIso),
      status,
      ...(directHit ? { bookingId: directHit.id, bookedByName: directHit.user_name } : {}),
    });

    cursor = addMinutes(cursor, stepMinutes > 0 ? stepMinutes : resource.slot_duration_minutes);
  }

  return slots;
}
