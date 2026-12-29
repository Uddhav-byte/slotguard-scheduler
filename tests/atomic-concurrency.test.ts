import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { openDatabase } from '../server/src/db/connection.js';
import { runMigrations } from '../server/src/db/migrate.js';
import { seedDatabase } from '../server/src/db/seed.js';
import { createBookingAtomic } from '../server/src/domain/booking-service.js';
import { runConcurrencyRaceTest } from '../server/src/domain/concurrency-lab.js';
import { ConflictError } from '../server/src/domain/errors.js';

describe('Atomic booking checks, buffers & idempotency', () => {
  it('allows exactly 1 booking under 20 concurrent race attempts', async () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    seedDatabase(db);

    const res = await runConcurrencyRaceTest(db, {
      resourceId: 'res_court_padel1',
      userId: 'usr_maya',
      startTime: '2027-02-15T14:00:00.000Z',
      endTime: '2027-02-15T15:00:00.000Z',
      concurrency: 20,
    });

    assert.equal(res.attempts, 20);
    assert.equal(res.succeeded, 1);
    assert.equal(res.conflicted, 19);
    assert.equal(res.failedOther, 0);
    assert.ok(res.winningBookingId);
    db.close();
  });

  it('returns existing booking on duplicate idempotency key', () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    seedDatabase(db);

    const first = createBookingAtomic(db, {
      resourceId: 'res_study_quiet4',
      userId: 'usr_maya',
      title: 'Exam Prep',
      startTime: '2027-02-16T10:00:00.000Z',
      endTime: '2027-02-16T11:00:00.000Z',
      idempotencyKey: 'fixed-idem-key-1234',
    });

    const second = createBookingAtomic(db, {
      resourceId: 'res_study_quiet4',
      userId: 'usr_maya',
      title: 'Exam Prep',
      startTime: '2027-02-16T10:00:00.000Z',
      endTime: '2027-02-16T11:00:00.000Z',
      idempotencyKey: 'fixed-idem-key-1234',
    });

    assert.equal(first.replayed, false);
    assert.equal(second.replayed, true);
    assert.equal(first.booking.id, second.booking.id);
    db.close();
  });

  it('enforces turnaround buffer window between bookings', () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    seedDatabase(db);

    createBookingAtomic(db, {
      resourceId: 'res_clinic_physio', // 15m buffer
      userId: 'usr_maya',
      title: 'Session A',
      startTime: '2027-02-17T10:00:00.000Z',
      endTime: '2027-02-17T10:45:00.000Z',
    });

    assert.throws(() => {
      createBookingAtomic(db, {
        resourceId: 'res_clinic_physio',
        userId: 'usr_liam',
        title: 'Session B too soon',
        startTime: '2027-02-17T10:50:00.000Z',
        endTime: '2027-02-17T11:35:00.000Z',
      });
    }, ConflictError);

    // Exactly 15m later succeeds
    const afterBuffer = createBookingAtomic(db, {
      resourceId: 'res_clinic_physio',
      userId: 'usr_liam',
      title: 'Session C after buffer',
      startTime: '2027-02-17T11:00:00.000Z',
      endTime: '2027-02-17T11:45:00.000Z',
    });
    assert.equal(afterBuffer.booking.status, 'confirmed');
    db.close();
  });
});
