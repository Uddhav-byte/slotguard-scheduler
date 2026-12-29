import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CancellationPolicy } from '../shared/types.js';
import { intervalsOverlap, intervalsOverlapWithBuffer } from '../shared/time.js';
import { evaluateCancellationPolicy } from '../server/src/domain/cancellation.js';

const strictClinicPolicy: CancellationPolicy = {
  id: 'pol_clinic_strict',
  name: 'Clinic 24h Notice',
  description: 'Strict clinic cancellation rules',
  freeCancelHours: 24,
  lateCancelHours: 4,
  minCancelHours: 4,
  lateFeePercent: 50,
  noShowFeePercent: 100,
};

describe('Interval overlap & buffer helpers', () => {
  it('treats adjacent half-open slots as non-overlapping', () => {
    assert.equal(
      intervalsOverlap(
        '2026-12-30T10:00:00.000Z',
        '2026-12-30T11:00:00.000Z',
        '2026-12-30T11:00:00.000Z',
        '2026-12-30T12:00:00.000Z',
      ),
      false,
    );
  });

  it('detects 1-minute overlap', () => {
    assert.equal(
      intervalsOverlap(
        '2026-12-30T10:00:00.000Z',
        '2026-12-30T11:01:00.000Z',
        '2026-12-30T11:00:00.000Z',
        '2026-12-30T12:00:00.000Z',
      ),
      true,
    );
  });

  it('enforces turnaround buffer window', () => {
    assert.equal(
      intervalsOverlapWithBuffer(
        '2026-12-30T11:05:00.000Z',
        '2026-12-30T12:00:00.000Z',
        '2026-12-30T10:00:00.000Z',
        '2026-12-30T11:00:00.000Z',
        15,
      ),
      true,
    );
    assert.equal(
      intervalsOverlapWithBuffer(
        '2026-12-30T11:15:00.000Z',
        '2026-12-30T12:00:00.000Z',
        '2026-12-30T10:00:00.000Z',
        '2026-12-30T11:00:00.000Z',
        15,
      ),
      false,
    );
  });
});

describe('Cancellation policy evaluator', () => {
  const now = new Date('2026-12-30T08:00:00.000Z');

  it('grants full refund outside free cancel window', () => {
    const res = evaluateCancellationPolicy(strictClinicPolicy, 10000, '2026-12-31T10:00:00.000Z', now);
    assert.equal(res.tier, 'free');
    assert.equal(res.allowed, true);
    assert.equal(res.refundCents, 10000);
    assert.equal(res.penaltyCents, 0);
  });

  it('applies partial penalty inside late cancel window', () => {
    const res = evaluateCancellationPolicy(strictClinicPolicy, 10000, '2026-12-30T18:00:00.000Z', now);
    assert.equal(res.tier, 'late_fee');
    assert.equal(res.allowed, true);
    assert.equal(res.penaltyCents, 5000);
    assert.equal(res.refundCents, 5000);
  });

  it('blocks self-service cancellation inside minimum notice window', () => {
    const res = evaluateCancellationPolicy(strictClinicPolicy, 10000, '2026-12-30T10:00:00.000Z', now);
    assert.equal(res.tier, 'blocked');
    assert.equal(res.allowed, false);
  });

  it('allows admin override with full refund', () => {
    const res = evaluateCancellationPolicy(strictClinicPolicy, 10000, '2026-12-30T08:30:00.000Z', now, true);
    assert.equal(res.tier, 'admin_override');
    assert.equal(res.allowed, true);
    assert.equal(res.refundCents, 10000);
    assert.equal(res.penaltyCents, 0);
  });
});
