import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { openDatabase } from '../server/src/db/connection.js';
import { runMigrations } from '../server/src/db/migrate.js';
import { seedDatabase } from '../server/src/db/seed.js';

describe('Database migrations & overlap guard triggers', () => {
  it('applies all migrations idempotently', () => {
    const db = openDatabase(':memory:');
    const firstRun = runMigrations(db);
    assert.equal(firstRun.length, 4);
    const secondRun = runMigrations(db);
    assert.equal(secondRun.length, 0);
    db.close();
  });

  it('rejects direct SQL overlapping insert bypassing service layer', () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    seedDatabase(db);

    const insert = db.prepare(`
      INSERT INTO bookings (
        id, resource_id, user_id, title, notes, start_time, end_time, status,
        price_cents, refund_cents, penalty_cents, idempotency_key, version, created_at, updated_at
      ) VALUES (?, 'res_study_quiet4', 'usr_maya', 'Test', '', ?, ?, 'confirmed', 0, 0, 0, ?, 1, ?, ?)
    `);

    const now = new Date().toISOString();
    insert.run('bk_t1', '2027-01-10T10:00:00.000Z', '2027-01-10T11:00:00.000Z', 'idem_1', now, now);

    assert.throws(() => {
      insert.run('bk_t2', '2027-01-10T10:30:00.000Z', '2027-01-10T11:30:00.000Z', 'idem_2', now, now);
    }, /BOOKING_OVERLAP_CONFLICT/);

    // Adjacent back-to-back slot succeeds cleanly
    insert.run('bk_t3', '2027-01-10T11:00:00.000Z', '2027-01-10T12:00:00.000Z', 'idem_3', now, now);
    db.close();
  });

  it('allows overlapping slot after prior booking is cancelled', () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    seedDatabase(db);
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO bookings (
        id, resource_id, user_id, title, notes, start_time, end_time, status,
        price_cents, refund_cents, penalty_cents, idempotency_key, version, created_at, updated_at
      ) VALUES ('bk_c1', 'res_study_quiet4', 'usr_maya', 'First', '', '2027-01-11T10:00:00.000Z', '2027-01-11T11:00:00.000Z', 'cancelled', 0, 0, 0, 'idem_c1', 1, ?, ?)
    `).run(now, now);

    db.prepare(`
      INSERT INTO bookings (
        id, resource_id, user_id, title, notes, start_time, end_time, status,
        price_cents, refund_cents, penalty_cents, idempotency_key, version, created_at, updated_at
      ) VALUES ('bk_c2', 'res_study_quiet4', 'usr_liam', 'Replacement', '', '2027-01-11T10:00:00.000Z', '2027-01-11T11:00:00.000Z', 'confirmed', 0, 0, 0, 'idem_c2', 1, ?, ?)
    `).run(now, now);

    db.close();
  });
});
