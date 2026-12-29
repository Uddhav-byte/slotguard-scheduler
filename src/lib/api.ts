import type {
  AdminReport,
  Booking,
  BookingEvent,
  CancellationPolicy,
  CancellationPreview,
  JobRecord,
  JobStatus,
  OutboxEmail,
  RaceTestResult,
  Resource,
  SlotAvailability,
  User,
  WaitlistEntry,
} from '../../shared/types';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

let activeUserId = 'usr_maya';

export function setApiUserId(userId: string) {
  activeUserId = userId;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'x-user-id': activeUserId,
      ...(init.headers ?? {}),
    },
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = data.error as { code?: string; message?: string; details?: Record<string, unknown> } | undefined;
    throw new ApiError(
      res.status,
      err?.code ?? 'API_ERROR',
      err?.message ?? `Request failed with HTTP ${res.status}`,
      err?.details,
    );
  }
  return data as T;
}

export const api = {
  getUsers: () => request<{ users: User[] }>('/users'),
  getPolicies: () => request<{ policies: CancellationPolicy[] }>('/policies'),
  getResources: (category?: string) =>
    request<{ resources: Resource[] }>(category ? `/resources?category=${category}` : '/resources'),
  getAvailability: (resourceId: string, date: string) =>
    request<{ resourceId: string; date: string; slots: SlotAvailability[] }>(
      `/resources/${resourceId}/availability?date=${encodeURIComponent(date)}`,
    ),
  getBookings: (params?: { mine?: boolean; status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.mine) qs.set('mine', 'true');
    if (params?.status) qs.set('status', params.status);
    return request<{ bookings: Booking[] }>(`/bookings?${qs.toString()}`);
  },
  getBookingDetail: (id: string) =>
    request<{ booking: Booking; events: BookingEvent[] }>(`/bookings/${id}`),
  createBooking: (body: {
    resourceId: string;
    title: string;
    notes?: string;
    startTime: string;
    endTime: string;
    idempotencyKey?: string;
  }) =>
    request<{ booking: Booking; replayed: boolean }>('/bookings', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  cancelBooking: (id: string, body: { reason: string; adminOverride?: boolean }) =>
    request<{ booking: Booking; preview: CancellationPreview; waitlistNotifiedCount: number }>(
      `/bookings/${id}/cancel`,
      { method: 'POST', body: JSON.stringify(body) },
    ),
  rescheduleBooking: (id: string, body: { startTime: string; endTime: string; reason?: string }) =>
    request<{ booking: Booking }>(`/bookings/${id}/reschedule`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  transitionBooking: (id: string, action: 'check-in' | 'complete' | 'no-show') =>
    request<{ booking: Booking }>(`/bookings/${id}/${action}`, { method: 'POST' }),
  getWaitlist: (mine = false) =>
    request<{ entries: WaitlistEntry[] }>(mine ? '/waitlist?mine=true' : '/waitlist'),
  joinWaitlist: (body: { resourceId: string; startTime: string; endTime: string }) =>
    request<{ entry: WaitlistEntry }>('/waitlist', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  runRaceTest: (body: {
    resourceId: string;
    startTime: string;
    endTime: string;
    concurrency: number;
  }) =>
    request<RaceTestResult>('/lab/race-test', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getAdminReport: (days = 30) => request<AdminReport>(`/admin/reports?days=${days}`),
  getQueue: (status?: string) =>
    request<{
      health: Record<JobStatus, number>;
      jobs: JobRecord[];
      outbox: OutboxEmail[];
      simulatingFailure: boolean;
    }>(status ? `/admin/queue?status=${status}` : '/admin/queue'),
  processQueueNow: () =>
    request<{ summary: Record<string, number>; health: Record<JobStatus, number> }>(
      '/admin/queue/process-now',
      { method: 'POST' },
    ),
  fastForwardReminders: () =>
    request<{ pulled: number; summary: Record<string, number>; health: Record<JobStatus, number> }>(
      '/admin/queue/fast-forward-reminders',
      { method: 'POST' },
    ),
  retryJob: (id: string) =>
    request<{ job: JobRecord }>(`/admin/queue/jobs/${id}/retry`, { method: 'POST' }),
  setSimulateFailure: (enabled: boolean) =>
    request<{ simulatingFailure: boolean }>('/admin/queue/simulate-failure', {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),
};
