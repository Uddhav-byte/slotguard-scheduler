export const MS_PER_MINUTE = 60_000;
export const MS_PER_HOUR = 3_600_000;
export const MS_PER_DAY = 86_400_000;

export function toIsoUtc(input: Date | string | number): string {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid date value: ${String(input)}`);
  }
  return d.toISOString();
}

export function addMinutes(date: Date | string, minutes: number): Date {
  const base = date instanceof Date ? date.getTime() : new Date(date).getTime();
  return new Date(base + minutes * MS_PER_MINUTE);
}

export function hoursBetween(from: Date | string, to: Date | string): number {
  const start = from instanceof Date ? from.getTime() : new Date(from).getTime();
  const end = to instanceof Date ? to.getTime() : new Date(to).getTime();
  return (end - start) / MS_PER_HOUR;
}

/**
 * Half-open interval overlap check: [aStart, aEnd) overlaps [bStart, bEnd).
 * Back-to-back slots where aEnd === bStart return false.
 */
export function intervalsOverlap(
  aStart: string | Date,
  aEnd: string | Date,
  bStart: string | Date,
  bEnd: string | Date,
): boolean {
  const as = aStart instanceof Date ? aStart.getTime() : new Date(aStart).getTime();
  const ae = aEnd instanceof Date ? aEnd.getTime() : new Date(aEnd).getTime();
  const bs = bStart instanceof Date ? bStart.getTime() : new Date(bStart).getTime();
  const be = bEnd instanceof Date ? bEnd.getTime() : new Date(bEnd).getTime();
  return as < be && ae > bs;
}

export function intervalsOverlapWithBuffer(
  aStart: string | Date,
  aEnd: string | Date,
  bStart: string | Date,
  bEnd: string | Date,
  bufferMinutes: number,
): boolean {
  const paddedStart = addMinutes(bStart, -bufferMinutes);
  const paddedEnd = addMinutes(bEnd, bufferMinutes);
  return intervalsOverlap(aStart, aEnd, paddedStart, paddedEnd);
}

export function formatUtcTimeRange(startIso: string, endIso: string): string {
  const fmt = (d: Date) =>
    `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  return `${fmt(new Date(startIso))} – ${fmt(new Date(endIso))} UTC`;
}

export function formatLocalDateKey(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatCurrency(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export function dayStartUtc(dateKey: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) {
    throw new Error(`Expected YYYY-MM-DD date key, received: ${dateKey}`);
  }
  const [, y, m, d] = match;
  return new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), 0, 0, 0, 0));
}

export function durationMinutes(startIso: string, endIso: string): number {
  return Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / MS_PER_MINUTE);
}
