import type { AdminReport, ResourceCategory, ResourceUtilizationRow } from '../../../shared/types.js';
import { durationMinutes } from '../../../shared/time.js';
import type { SqliteDb } from '../db/connection.js';
import { getQueueHealth } from '../queue/inspector.js';
import { buildPeakHoursMatrix } from './heatmap-csv.js';

interface ResourceMetaRow {
  id: string;
  name: string;
  category: ResourceCategory;
  open_hour: number;
  close_hour: number;
}

interface BookingAggRow {
  id: string;
  resource_id: string;
  start_time: string;
  end_time: string;
  status: string;
  price_cents: number;
  refund_cents: number;
  penalty_cents: number;
  cancellation_tier: string | null;
}

export function buildAdminReport(
  db: SqliteDb,
  rangeDays = 30,
  now: Date = new Date(),
): AdminReport {
  const sinceIso = new Date(now.getTime() - rangeDays * 86_400_000).toISOString();

  const resources = db
    .prepare('SELECT id, name, category, open_hour, close_hour FROM resources ORDER BY category, name')
    .all() as unknown as ResourceMetaRow[];

  const bookings = db
    .prepare(
      `SELECT id, resource_id, start_time, end_time, status, price_cents, refund_cents, penalty_cents, cancellation_tier
       FROM bookings
       WHERE start_time >= ?`,
    )
    .all(sinceIso) as unknown as BookingAggRow[];

  const byResourceMap = new Map<string, ResourceUtilizationRow>();
  for (const r of resources) {
    const dailyMinutes = (r.close_hour - r.open_hour) * 60;
    const availableMinutes = Math.max(dailyMinutes * rangeDays, 60);
    byResourceMap.set(r.id, {
      resourceId: r.id,
      resourceName: r.name,
      category: r.category,
      totalBookings: 0,
      confirmedCount: 0,
      completedCount: 0,
      cancelledCount: 0,
      noShowCount: 0,
      bookedMinutes: 0,
      availableMinutes,
      utilizationPercent: 0,
      grossRevenueCents: 0,
      penaltyRevenueCents: 0,
      refundedCents: 0,
    });
  }

  let activeBookings = 0;
  let completedBookings = 0;
  let cancelledBookings = 0;
  let lateCancellations = 0;
  let noShows = 0;
  let grossRevenueCents = 0;
  let refundedCents = 0;
  let penaltyRevenueTotal = 0;

  for (const b of bookings) {
    const row = byResourceMap.get(b.resource_id);
    if (!row) continue;

    row.totalBookings += 1;
    grossRevenueCents += b.price_cents;
    refundedCents += b.refund_cents;
    row.grossRevenueCents += b.price_cents;
    row.refundedCents += b.refund_cents;

    if (b.status === 'confirmed' || b.status === 'checked_in') {
      activeBookings += 1;
      row.confirmedCount += 1;
      row.bookedMinutes += durationMinutes(b.start_time, b.end_time);
    } else if (b.status === 'completed') {
      completedBookings += 1;
      row.completedCount += 1;
      row.bookedMinutes += durationMinutes(b.start_time, b.end_time);
    } else if (b.status === 'cancelled') {
      cancelledBookings += 1;
      row.cancelledCount += 1;
      row.penaltyRevenueCents += b.penalty_cents;
      penaltyRevenueTotal += b.penalty_cents;
      if (b.cancellation_tier === 'late_fee') lateCancellations += 1;
    } else if (b.status === 'no_show') {
      noShows += 1;
      row.noShowCount += 1;
      row.penaltyRevenueCents += b.penalty_cents;
      penaltyRevenueTotal += b.penalty_cents;
    }
  }

  const byResource = Array.from(byResourceMap.values()).map((r) => ({
    ...r,
    utilizationPercent: Number(((r.bookedMinutes / r.availableMinutes) * 100).toFixed(1)),
  }));

  const categoryTotals = new Map<
    ResourceCategory,
    { bookings: number; bookedMin: number; availMin: number; netRev: number }
  >();
  for (const r of byResource) {
    const curr = categoryTotals.get(r.category) ?? {
      bookings: 0,
      bookedMin: 0,
      availMin: 0,
      netRev: 0,
    };
    curr.bookings += r.totalBookings;
    curr.bookedMin += r.bookedMinutes;
    curr.availMin += r.availableMinutes;
    curr.netRev += r.grossRevenueCents - r.refundedCents;
    categoryTotals.set(r.category, curr);
  }

  const byCategory = Array.from(categoryTotals.entries()).map(([category, agg]) => ({
    category,
    bookings: agg.bookings,
    utilizationPercent: Number(((agg.bookedMin / Math.max(agg.availMin, 1)) * 100).toFixed(1)),
    netRevenueCents: agg.netRev,
  }));

  const totalBookings = bookings.length;
  const cancellationRatePercent =
    totalBookings > 0 ? Number(((cancelledBookings / totalBookings) * 100).toFixed(1)) : 0;
  const avgUtilizationPercent =
    byResource.length > 0
      ? Number(
          (
            byResource.reduce((sum, r) => sum + r.utilizationPercent, 0) / byResource.length
          ).toFixed(1),
        )
      : 0;

  const blockedConflicts = Number(
    (
      db.prepare('SELECT COUNT(*) AS count FROM conflict_attempts WHERE created_at >= ?').get(
        sinceIso,
      ) as { count: number }
    ).count,
  );

  const waitlistWaiting = Number(
    (
      db.prepare("SELECT COUNT(*) AS count FROM waitlist_entries WHERE status = 'waiting'").get() as {
        count: number;
      }
    ).count,
  );

  const recentConflicts = db
    .prepare(
      `SELECT c.id, c.resource_id, r.name AS resource_name, c.requested_start, c.requested_end,
              c.reason, c.source, c.created_at
       FROM conflict_attempts c
       LEFT JOIN resources r ON r.id = c.resource_id
       ORDER BY c.created_at DESC
       LIMIT 20`,
    )
    .all() as Array<{
    id: string;
    resource_id: string;
    resource_name: string | null;
    requested_start: string;
    requested_end: string;
    reason: string;
    source: string;
    created_at: string;
  }>;

  const netRevenueCents = grossRevenueCents - refundedCents;
  void penaltyRevenueTotal;

  return {
    generatedAt: now.toISOString(),
    rangeDays,
    summary: {
      totalBookings,
      activeBookings,
      completedBookings,
      cancelledBookings,
      lateCancellations,
      noShows,
      cancellationRatePercent,
      avgUtilizationPercent,
      grossRevenueCents,
      netRevenueCents,
      refundedCents,
      blockedConflicts,
      waitlistWaiting,
    },
    byResource,
    byCategory,
    peakHours: buildPeakHoursMatrix(bookings),
    recentConflicts: recentConflicts.map((c) => ({
      id: c.id,
      resourceId: c.resource_id,
      resourceName: c.resource_name ?? c.resource_id,
      requestedStart: c.requested_start,
      requestedEnd: c.requested_end,
      reason: c.reason,
      source: c.source,
      createdAt: c.created_at,
    })),
    queueHealth: getQueueHealth(db),
  };
}
