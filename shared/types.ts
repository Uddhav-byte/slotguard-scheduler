export type ResourceCategory = 'clinic' | 'court' | 'study_room';

export type UserRole = 'member' | 'admin';

export type BookingStatus =
  | 'confirmed'
  | 'checked_in'
  | 'completed'
  | 'cancelled'
  | 'no_show';

export type CancellationTier = 'free' | 'late_fee' | 'blocked' | 'admin_override';

export type JobStatus = 'pending' | 'processing' | 'completed' | 'failed' | 'dead' | 'cancelled';

export type JobType =
  | 'booking.confirmation'
  | 'booking.reminder_24h'
  | 'booking.reminder_1h'
  | 'booking.cancelled'
  | 'booking.rescheduled'
  | 'waitlist.notified';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

export interface CancellationPolicy {
  id: string;
  name: string;
  description: string;
  freeCancelHours: number;
  lateCancelHours: number;
  minCancelHours: number;
  lateFeePercent: number;
  noShowFeePercent: number;
}

export interface Resource {
  id: string;
  slug: string;
  name: string;
  category: ResourceCategory;
  location: string;
  description: string;
  capacity: number;
  slotDurationMinutes: number;
  bufferMinutes: number;
  openHour: number;
  closeHour: number;
  priceCents: number;
  amenities: string[];
  active: boolean;
  policyId: string;
  policy?: CancellationPolicy;
}

export interface SlotAvailability {
  startTime: string;
  endTime: string;
  label: string;
  status: 'available' | 'booked' | 'buffer' | 'past';
  bookingId?: string;
  bookedByName?: string;
}

export interface CancellationPreview {
  tier: CancellationTier;
  allowed: boolean;
  hoursUntilStart: number;
  refundCents: number;
  penaltyCents: number;
  explanation: string;
}

export interface Booking {
  id: string;
  resourceId: string;
  userId: string;
  title: string;
  notes: string;
  startTime: string;
  endTime: string;
  status: BookingStatus;
  priceCents: number;
  refundCents: number;
  penaltyCents: number;
  cancellationTier: CancellationTier | null;
  cancellationReason: string | null;
  cancelledAt: string | null;
  idempotencyKey: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  resourceName?: string;
  resourceCategory?: ResourceCategory;
  resourceLocation?: string;
  userName?: string;
  userEmail?: string;
  cancellationPreview?: CancellationPreview;
}

export interface BookingEvent {
  id: string;
  bookingId: string;
  actorId: string | null;
  actorName: string | null;
  eventType: string;
  detail: Record<string, unknown>;
  createdAt: string;
}

export interface WaitlistEntry {
  id: string;
  resourceId: string;
  userId: string;
  startTime: string;
  endTime: string;
  status: 'waiting' | 'notified' | 'booked' | 'expired';
  notifiedAt: string | null;
  createdAt: string;
  resourceName?: string;
  userName?: string;
  userEmail?: string;
}

export interface JobRecord {
  id: string;
  type: JobType;
  dedupeKey: string | null;
  bookingId: string | null;
  payload: Record<string, unknown>;
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  runAt: string;
  lockedAt: string | null;
  lockedBy: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OutboxEmail {
  id: string;
  jobId: string | null;
  bookingId: string | null;
  recipient: string;
  subject: string;
  bodyText: string;
  bodyHtml: string;
  template: string;
  status: 'sent' | 'simulated_failure';
  sentAt: string;
}

export interface ResourceUtilizationRow {
  resourceId: string;
  resourceName: string;
  category: ResourceCategory;
  totalBookings: number;
  confirmedCount: number;
  completedCount: number;
  cancelledCount: number;
  noShowCount: number;
  bookedMinutes: number;
  availableMinutes: number;
  utilizationPercent: number;
  grossRevenueCents: number;
  penaltyRevenueCents: number;
  refundedCents: number;
}

export interface PeakHourCell {
  dayOfWeek: number; // 0=Sun..6=Sat
  hour: number;
  count: number;
}

export interface AdminReport {
  generatedAt: string;
  rangeDays: number;
  summary: {
    totalBookings: number;
    activeBookings: number;
    completedBookings: number;
    cancelledBookings: number;
    lateCancellations: number;
    noShows: number;
    cancellationRatePercent: number;
    avgUtilizationPercent: number;
    grossRevenueCents: number;
    netRevenueCents: number;
    refundedCents: number;
    blockedConflicts: number;
    waitlistWaiting: number;
  };
  byResource: ResourceUtilizationRow[];
  byCategory: Array<{
    category: ResourceCategory;
    bookings: number;
    utilizationPercent: number;
    netRevenueCents: number;
  }>;
  peakHours: PeakHourCell[];
  recentConflicts: Array<{
    id: string;
    resourceId: string;
    resourceName: string;
    requestedStart: string;
    requestedEnd: string;
    reason: string;
    source: string;
    createdAt: string;
  }>;
  queueHealth: Record<JobStatus, number>;
}

export interface RaceTestResult {
  resourceId: string;
  startTime: string;
  endTime: string;
  attempts: number;
  succeeded: number;
  conflicted: number;
  failedOther: number;
  winningBookingId: string | null;
  durationMs: number;
  outcomes: Array<{
    worker: number;
    status: 'created' | 'conflict' | 'error';
    httpCode: number;
    message: string;
    latencyMs: number;
  }>;
}
