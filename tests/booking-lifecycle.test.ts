import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { User } from '../shared/types.js';
import { openDatabase } from '../server/src/db/connection.js';
import { runMigrations } from '../server/src/db/migrate.js';
import { seedDatabase } from '../server/src/db/seed.js';
import {
  cancelBookingAtomic,
  createBookingAtomic,
  rescheduleBookingAtomic,
} from '../server/src/domain/booking-service.js';
import { PolicyViolationError } from '../server/src/domain/errors.js';
import { joinWaitlist } from '../server/src/domain/waitlist-service.js';

const member: User = {
  id: 'usr_maya',
  name: 'Maya Patel',
  email: 'maya.patel@example.com',
  role: 'member',
  createdAt: '',
};

const admin: User = {
  id: 'usr_admin',
  name: 'Alex Rivera',
  email: 'admin@slotguard.local',
  role: 'admin',
  createdAt: '',
};

describe('Cancellation rules, reschedule & waitlist notification', () => {
  it('cancels pending reminders and notifies waitlist on cancellation', () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    seedDatabase(db);
    const now = new Date('2027-03-01T08:00:00.000Z');

    const { booking } = createBookingAtomic(
      db,
      {
        resourceId: 'res_clinic_physio',
        userId: member.id,
        title: 'Therapy',
        startTime: '2027-03-03T12:00:00.000Z',
        endTime: '2027-03-03T12:45:00.000Z',
      },
      now,
    );

    joinWaitlist(db, {
      resourceId: 'res_clinic_physio',
      userId: 'usr_liam',
      startTime: '2027-03-03T12:00:00.000Z',
      endTime: '2027-03-03T12:45:00.000Z',
    });

    const res = cancelBookingAtomic(
      db,
      { bookingId: booking.id, actor: member, reason: 'Recovering early' },
      now,
    );

    assert.equal(res.preview.tier, 'free');
    assert.equal(res.waitlistNotifiedCount, 1);

    const cancelledReminders = (
      db
        .prepare(
          `SELECT COUNT(*) AS count FROM jobs
           WHERE booking_id = ? AND status = 'cancelled' AND type LIKE 'booking.reminder_%'`,
        )
        .get(booking.id) as { count: number }
    ).count;
    assert.equal(cancelledReminders, 2);
    db.close();
  });

  it('blocks member self-cancellation inside minimum window but permits admin override', () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    seedDatabase(db);
    const now = new Date('2027-03-05T10:00:00.000Z');

    const { booking } = createBookingAtomic(
      db,
      {
        resourceId: 'res_clinic_physio', // 4h min cancel window
        userId: member.id,
        title: 'Urgent Eval',
        startTime: '2027-03-05T12:00:00.000Z',
        endTime: '2027-03-05T12:45:00.000Z',
      },
      now,
    );

    assert.throws(() => {
      cancelBookingAtomic(
        db,
        { bookingId: booking.id, actor: member, reason: 'Too late' },
        now,
      );
    }, PolicyViolationError);

    const overridden = cancelBookingAtomic(
      db,
      { bookingId: booking.id, actor: admin, reason: 'Medical exception', adminOverride: true },
      now,
    );
    assert.equal(overridden.preview.tier, 'admin_override');
    assert.equal(overridden.booking.refundCents, overridden.booking.priceCents);
    db.close();
  });

  it('reschedules atomically and increments booking version', () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    seedDatabase(db);
    const now = new Date('2027-03-10T08:00:00.000Z');

    const { booking } = createBookingAtomic(
      db,
      {
        resourceId: 'res_study_quiet4',
        userId: member.id,
        title: 'Capstone',
        startTime: '2027-03-12T10:00:00.000Z',
        endTime: '2027-03-12T11:00:00.000Z',
      },
      now,
    );

    const moved = rescheduleBookingAtomic(
      db,
      {
        bookingId: booking.id,
        actor: member,
        newStartTime: '2027-03-12T14:00:00.000Z',
        newEndTime: '2027-03-12T15:00:00.000Z',
        reason: 'Teammate conflict',
      },
      now,
    );

    assert.equal(moved.version, 2);
    assert.equal(moved.startTime, '2027-03-12T14:00:00.000Z');
    db.close();
  });
});
