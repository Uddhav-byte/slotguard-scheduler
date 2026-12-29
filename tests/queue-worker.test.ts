import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { openDatabase } from '../server/src/db/connection.js';
import { runMigrations } from '../server/src/db/migrate.js';
import { seedDatabase } from '../server/src/db/seed.js';
import { createBookingAtomic } from '../server/src/domain/booking-service.js';
import { recoverStaleLocks } from '../server/src/queue/claimer.js';
import { enqueueJob } from '../server/src/queue/job-repo.js';
import { listOutboxEmails, retryJobNow } from '../server/src/queue/inspector.js';
import { createOutboxTransport } from '../server/src/queue/transport.js';
import { BackgroundQueueWorker } from '../server/src/queue/worker.js';

describe('Background email & reminder queue', () => {
  it('processes confirmation jobs and writes to email outbox', async () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    seedDatabase(db);
    const transport = createOutboxTransport(db);
    const worker = new BackgroundQueueWorker(db, transport, { baseBackoffMs: 10 });

    const now = new Date('2027-04-01T08:00:00.000Z');
    createBookingAtomic(
      db,
      {
        resourceId: 'res_court_padel1',
        userId: 'usr_maya',
        title: 'Morning Padel',
        startTime: '2027-04-03T10:00:00.000Z',
        endTime: '2027-04-03T11:00:00.000Z',
      },
      now,
    );

    const summary = await worker.tick(now);
    assert.ok(summary.completed >= 1);
    const outbox = listOutboxEmails(db);
    assert.ok(outbox.some((e) => e.subject.includes('Indoor Padel Court 1') && e.status === 'sent'));
    db.close();
  });

  it('retries failed jobs and moves them to dead-letter queue after max attempts', async () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    seedDatabase(db);
    const transport = createOutboxTransport(db);
    transport.setSimulateFailure(true);
    const worker = new BackgroundQueueWorker(db, transport, { baseBackoffMs: 1 });

    const baseNow = new Date('2027-04-01T08:00:00.000Z');
    const jobId = enqueueJob(db, {
      type: 'booking.confirmation',
      bookingId: 'bk_seed_2',
      payload: { bookingId: 'bk_seed_2' },
      runAt: baseNow.toISOString(),
      maxAttempts: 2,
    });
    assert.ok(jobId);

    const statusOf = () => ({
      ...(db.prepare('SELECT status, attempts FROM jobs WHERE id = ?').get(jobId!) as {
        status: string;
        attempts: number;
      }),
    });

    await worker.tick(new Date(baseNow.getTime() + 50));
    assert.deepEqual(statusOf(), { status: 'failed', attempts: 1 });

    await worker.tick(new Date(baseNow.getTime() + 5_000));
    assert.deepEqual(statusOf(), { status: 'dead', attempts: 2 });

    // Admin retry restores job to pending and clears failure
    transport.setSimulateFailure(false);
    const retried = retryJobNow(db, jobId!);
    assert.equal(retried.status, 'pending');
    assert.equal(retried.attempts, 0);

    await worker.tick(new Date(Date.now() + 1000));
    assert.deepEqual(statusOf(), { status: 'completed', attempts: 1 });
    db.close();
  });

  it('recovers stale processing locks after worker crash timeout', () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    seedDatabase(db);

    const oldIso = new Date(Date.now() - 120_000).toISOString();
    db.prepare(
      `INSERT INTO jobs (id, type, booking_id, payload_json, status, attempts, max_attempts, run_at, locked_at, locked_by, created_at, updated_at)
       VALUES ('job_stale_1', 'booking.confirmation', 'bk_seed_1', '{}', 'processing', 1, 4, ?, ?, 'dead-worker', ?, ?)`,
    ).run(oldIso, oldIso, oldIso, oldIso);

    const recovered = recoverStaleLocks(db, 30_000);
    assert.equal(recovered, 1);
    db.close();
  });
});
