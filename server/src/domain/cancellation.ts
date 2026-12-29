import type { CancellationPolicy, CancellationPreview } from '../../../shared/types.js';
import { formatCurrency, hoursBetween } from '../../../shared/time.js';

export function evaluateCancellationPolicy(
  policy: CancellationPolicy,
  priceCents: number,
  startTimeIso: string,
  now: Date = new Date(),
  adminOverride = false,
): CancellationPreview {
  const hoursUntilStart = Number(hoursBetween(now, startTimeIso).toFixed(2));

  if (adminOverride) {
    return {
      tier: 'admin_override',
      allowed: true,
      hoursUntilStart,
      refundCents: priceCents,
      penaltyCents: 0,
      explanation: 'Admin override grants full refund regardless of notice window.',
    };
  }

  if (hoursUntilStart < policy.minCancelHours) {
    return {
      tier: 'blocked',
      allowed: false,
      hoursUntilStart,
      refundCents: 0,
      penaltyCents: priceCents,
      explanation:
        hoursUntilStart <= 0
          ? 'This booking has already started and can no longer be self-cancelled.'
          : `Self-service cancellation closes ${policy.minCancelHours}h before start (${hoursUntilStart.toFixed(1)}h remaining). Contact an admin for override.`,
    };
  }

  if (hoursUntilStart >= policy.freeCancelHours) {
    return {
      tier: 'free',
      allowed: true,
      hoursUntilStart,
      refundCents: priceCents,
      penaltyCents: 0,
      explanation: `Free cancellation (${hoursUntilStart.toFixed(1)}h notice ≥ ${policy.freeCancelHours}h threshold). Full refund: ${formatCurrency(priceCents)}.`,
    };
  }

  const penaltyCents = Math.round((priceCents * policy.lateFeePercent) / 100);
  const refundCents = Math.max(0, priceCents - penaltyCents);

  return {
    tier: 'late_fee',
    allowed: true,
    hoursUntilStart,
    refundCents,
    penaltyCents,
    explanation: `Late cancellation (${hoursUntilStart.toFixed(1)}h notice < ${policy.freeCancelHours}h). ${policy.lateFeePercent}% fee (${formatCurrency(penaltyCents)}); refund: ${formatCurrency(refundCents)}.`,
  };
}
