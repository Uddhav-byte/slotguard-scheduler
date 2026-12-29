import crypto from 'node:crypto';
import type { RaceTestResult } from '../../../shared/types.js';
import type { SqliteDb } from '../db/connection.js';
import { createBookingAtomic } from './booking-service.js';
import { ConflictError } from './errors.js';

/**
 * Fires N concurrent microtask-dispatched booking attempts for the exact same
 * slot and resource against the atomic booking engine. Demonstrates that
 * BEGIN IMMEDIATE + DB overlap triggers guarantee exactly one winner.
 */
export async function runConcurrencyRaceTest(
  db: SqliteDb,
  params: {
    resourceId: string;
    userId: string;
    startTime: string;
    endTime: string;
    concurrency: number;
  },
): Promise<RaceTestResult> {
  const startedAt = performance.now();
  const batchId = crypto.randomUUID().slice(0, 6);

  const outcomes = await Promise.all(
    Array.from({ length: params.concurrency }, async (_, idx) => {
      const worker = idx + 1;
      const t0 = performance.now();
      await Promise.resolve();
      try {
        const res = createBookingAtomic(db, {
          resourceId: params.resourceId,
          userId: params.userId,
          title: `Race Lab Probe #${worker} (${batchId})`,
          notes: 'Automated double-booking concurrency verification.',
          startTime: params.startTime,
          endTime: params.endTime,
          idempotencyKey: `race_${batchId}_${worker}`,
          source: 'race_lab',
        });
        return {
          worker,
          status: 'created' as const,
          httpCode: 201,
          message: `Booked (${res.booking.id})`,
          bookingId: res.booking.id,
          latencyMs: Math.round(performance.now() - t0),
        };
      } catch (err) {
        if (err instanceof ConflictError) {
          return {
            worker,
            status: 'conflict' as const,
            httpCode: 409,
            message: err.message,
            bookingId: null,
            latencyMs: Math.round(performance.now() - t0),
          };
        }
        return {
          worker,
          status: 'error' as const,
          httpCode: 500,
          message: err instanceof Error ? err.message : 'Unexpected error',
          bookingId: null,
          latencyMs: Math.round(performance.now() - t0),
        };
      }
    }),
  );

  const winner = outcomes.find((o) => o.status === 'created');
  return {
    resourceId: params.resourceId,
    startTime: params.startTime,
    endTime: params.endTime,
    attempts: params.concurrency,
    succeeded: outcomes.filter((o) => o.status === 'created').length,
    conflicted: outcomes.filter((o) => o.status === 'conflict').length,
    failedOther: outcomes.filter((o) => o.status === 'error').length,
    winningBookingId: winner?.bookingId ?? null,
    durationMs: Math.round(performance.now() - startedAt),
    outcomes: outcomes.map(({ worker, status, httpCode, message, latencyMs }) => ({
      worker,
      status,
      httpCode,
      message,
      latencyMs,
    })),
  };
}
