import type { AdminReport, PeakHourCell } from '../../../shared/types.js';

export function buildPeakHoursMatrix(
  bookings: Array<{ start_time: string; status: string }>,
): PeakHourCell[] {
  const counts = new Map<string, number>();

  for (const b of bookings) {
    if (b.status === 'cancelled') continue;
    const d = new Date(b.start_time);
    const dayOfWeek = d.getUTCDay();
    const hour = d.getUTCHours();
    const key = `${dayOfWeek}:${hour}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .map(([key, count]) => {
      const [dayStr, hourStr] = key.split(':');
      return { dayOfWeek: Number(dayStr), hour: Number(hourStr), count };
    })
    .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.hour - b.hour);
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function renderReportCsv(report: AdminReport): string {
  const headers = [
    'Resource ID',
    'Resource Name',
    'Category',
    'Total Bookings',
    'Confirmed',
    'Completed',
    'Cancelled',
    'No Shows',
    'Booked Minutes',
    'Available Minutes',
    'Utilization (%)',
    'Gross Revenue ($)',
    'Refunded ($)',
    'Penalty Revenue ($)',
  ];

  const rows = report.byResource.map((r) => [
    r.resourceId,
    r.resourceName,
    r.category,
    r.totalBookings,
    r.confirmedCount,
    r.completedCount,
    r.cancelledCount,
    r.noShowCount,
    r.bookedMinutes,
    r.availableMinutes,
    r.utilizationPercent,
    (r.grossRevenueCents / 100).toFixed(2),
    (r.refundedCents / 100).toFixed(2),
    (r.penaltyRevenueCents / 100).toFixed(2),
  ]);

  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}
