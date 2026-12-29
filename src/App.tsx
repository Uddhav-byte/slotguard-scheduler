import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  CalendarDays,
  ClipboardList,
  Flame,
  Moon,
  ShieldCheck,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import type {
  AdminReport,
  Booking,
  JobRecord,
  JobStatus,
  OutboxEmail,
  Resource,
  ResourceCategory,
  SlotAvailability,
  User,
  WaitlistEntry,
} from '../shared/types';
import { formatLocalDateKey } from '../shared/time';
import { ApiError, api, setApiUserId } from './lib/api';
import { AdminDashboard } from './components/AdminDashboard';
import { BookingModal } from './components/BookingModal';
import { CancelModal } from './components/CancelModal';
import { MyBookings } from './components/MyBookings';
import { QueueInspector } from './components/QueueInspector';
import { RaceLab } from './components/RaceLab';
import { RescheduleDrawer } from './components/RescheduleDrawer';
import { ResourceCatalog } from './components/ResourceCatalog';
import { SlotGrid } from './components/SlotGrid';
import { ToastStack, useToasts } from './components/Toast';

type Tab = 'schedule' | 'bookings' | 'race' | 'admin' | 'queue';

const EMPTY_HEALTH: Record<JobStatus, number> = {
  pending: 0,
  processing: 0,
  completed: 0,
  failed: 0,
  dead: 0,
  cancelled: 0,
};

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [tab, setTab] = useState<Tab>('schedule');
  const [users, setUsers] = useState<User[]>([]);
  const [currentUser, setCurrentUser] = useState<User | null>(null);

  const [category, setCategory] = useState<ResourceCategory | 'all'>('all');
  const [resources, setResources] = useState<Resource[]>([]);
  const [selectedResource, setSelectedResource] = useState<Resource | null>(null);
  const [date, setDate] = useState(() => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + 1);
    return formatLocalDateKey(d);
  });
  const [slots, setSlots] = useState<SlotAvailability[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);

  const [bookingSlot, setBookingSlot] = useState<SlotAvailability | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Booking | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<Booking | null>(null);

  const [bookings, setBookings] = useState<Booking[]>([]);
  const [waitlist, setWaitlist] = useState<WaitlistEntry[]>([]);
  const [showAllBookings, setShowAllBookings] = useState(false);

  const [rangeDays, setRangeDays] = useState(30);
  const [report, setReport] = useState<AdminReport | null>(null);
  const [queueHealth, setQueueHealth] = useState<Record<JobStatus, number>>(EMPTY_HEALTH);
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [outbox, setOutbox] = useState<OutboxEmail[]>([]);
  const [simulatingFailure, setSimulatingFailure] = useState(false);

  const { toasts, pushToast } = useToasts();

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const loadAvailability = useCallback(async (resourceId: string, dateKey: string) => {
    setLoadingSlots(true);
    try {
      const res = await api.getAvailability(resourceId, dateKey);
      setSlots(res.slots);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to load slots', 'error');
    } finally {
      setLoadingSlots(false);
    }
  }, [pushToast]);

  const loadBookings = useCallback(async (all: boolean) => {
    const [bkRes, wlRes] = await Promise.all([
      api.getBookings({ mine: !all }),
      api.getWaitlist(!all),
    ]);
    setBookings(bkRes.bookings);
    setWaitlist(wlRes.entries);
  }, []);

  const loadAdmin = useCallback(async (days: number) => {
    const res = await api.getAdminReport(days);
    setReport(res);
  }, []);

  const loadQueue = useCallback(async () => {
    const res = await api.getQueue();
    setQueueHealth(res.health);
    setJobs(res.jobs);
    setOutbox(res.outbox);
    setSimulatingFailure(res.simulatingFailure);
  }, []);

  useEffect(() => {
    void Promise.all([api.getUsers(), api.getResources()]).then(([uRes, rRes]) => {
      setUsers(uRes.users);
      const initial = uRes.users.find((u) => u.id === 'usr_maya') ?? uRes.users[0] ?? null;
      if (initial) {
        setApiUserId(initial.id);
        setCurrentUser(initial);
      }
      setResources(rRes.resources);
      setSelectedResource(rRes.resources[0] ?? null);
    });
  }, []);

  useEffect(() => {
    if (!currentUser) return;
    void api.getResources(category === 'all' ? undefined : category).then((res) => {
      setResources(res.resources);
      if (res.resources.length > 0 && !res.resources.some((r) => r.id === selectedResource?.id)) {
        setSelectedResource(res.resources[0]);
      }
    });
  }, [category, currentUser, selectedResource?.id]);

  useEffect(() => {
    if (selectedResource) {
      void loadAvailability(selectedResource.id, date);
    }
  }, [selectedResource, date, loadAvailability]);

  useEffect(() => {
    if (!currentUser) return;
    if (tab === 'bookings') void loadBookings(showAllBookings);
    if (tab === 'admin') void loadAdmin(rangeDays);
    if (tab === 'queue') void loadQueue();
  }, [tab, currentUser, showAllBookings, rangeDays, loadBookings, loadAdmin, loadQueue]);

  function handleUserSwitch(userId: string) {
    const next = users.find((u) => u.id === userId);
    if (!next) return;
    setApiUserId(next.id);
    setCurrentUser(next);
    pushToast(`Switched active user to ${next.name} (${next.role})`, 'info');
  }

  async function handleCreateBooking(payload: {
    title: string;
    notes: string;
    idempotencyKey: string;
  }) {
    if (!selectedResource || !bookingSlot) return;
    try {
      const res = await api.createBooking({
        resourceId: selectedResource.id,
        title: payload.title,
        notes: payload.notes,
        startTime: bookingSlot.startTime,
        endTime: bookingSlot.endTime,
        idempotencyKey: payload.idempotencyKey,
      });
      setBookingSlot(null);
      pushToast(
        res.replayed
          ? `Idempotent replay returned booking ${res.booking.id}`
          : `Confirmed ${res.booking.id} · confirmation email queued`,
        'success',
      );
      await loadAvailability(selectedResource.id, date);
      void loadQueue();
    } catch (err) {
      pushToast(err instanceof ApiError ? `${err.code}: ${err.message}` : 'Booking failed', 'error');
    }
  }

  async function handleJoinWaitlist(slot: SlotAvailability) {
    if (!selectedResource) return;
    try {
      await api.joinWaitlist({
        resourceId: selectedResource.id,
        startTime: slot.startTime,
        endTime: slot.endTime,
      });
      pushToast('Added to waitlist — you will be emailed if this slot opens up.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to join waitlist', 'error');
    }
  }

  async function handleCancelBooking(params: { reason: string; adminOverride: boolean }) {
    if (!cancelTarget) return;
    try {
      const res = await api.cancelBooking(cancelTarget.id, params);
      setCancelTarget(null);
      pushToast(
        `Cancelled (${res.preview.tier}). Waitlist notified: ${res.waitlistNotifiedCount}.`,
        'success',
      );
      await loadBookings(showAllBookings);
      if (selectedResource) void loadAvailability(selectedResource.id, date);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Cancel failed', 'error');
    }
  }

  async function handleReschedule(slot: SlotAvailability, reason: string) {
    if (!rescheduleTarget) return;
    try {
      await api.rescheduleBooking(rescheduleTarget.id, {
        startTime: slot.startTime,
        endTime: slot.endTime,
        reason,
      });
      setRescheduleTarget(null);
      pushToast('Booking moved atomically & reminders refreshed.', 'success');
      await loadBookings(showAllBookings);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Reschedule failed', 'error');
    }
  }

  async function handleTransition(b: Booking, action: 'check-in' | 'complete' | 'no-show') {
    try {
      await api.transitionBooking(b.id, action);
      pushToast(`Updated ${b.id} → ${action}`, 'success');
      await loadBookings(showAllBookings);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Transition failed', 'error');
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark">
              <ShieldCheck size={19} />
            </div>
            <div>
              SlotGuard
              <span className="brand-sub">Conflict-Aware Scheduler</span>
            </div>
          </div>

          <nav className="nav-tabs" aria-label="Workspace sections">
            {([
              ['schedule', 'Book Slots', CalendarDays],
              ['bookings', 'Bookings', ClipboardList],
              ['race', 'Race Lab', Flame],
              ['admin', 'Admin Reports', BarChart3],
              ['queue', 'Queue & Outbox', Activity],
            ] as const).map(([id, label, Icon]) => (
              <button key={id} className={`nav-tab ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>
                <Icon size={14} /> {label}
              </button>
            ))}
          </nav>

          <div className="topbar-controls">
            {currentUser && (
              <div className="user-select-wrap">
                <UserIcon size={13} />
                <select
                  className="user-select"
                  value={currentUser.id}
                  onChange={(e) => handleUserSwitch(e.target.value)}
                  aria-label="Switch active user"
                >
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.role})
                    </option>
                  ))}
                </select>
              </div>
            )}
            <button
              className="btn btn-icon"
              onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              title="Toggle theme"
              aria-label="Toggle color theme"
            >
              {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
            </button>
          </div>
        </div>
      </header>

      <main className="main-container">
        {tab === 'schedule' && (
          <>
            <div className="page-header">
              <div>
                <h1 className="page-title">Book Clinics, Courts & Study Rooms</h1>
                <p className="page-subtitle">
                  Atomic transactional conflict checks, enforced turnaround buffers, and tier-based cancellation policies.
                </p>
              </div>
            </div>
            <div className="booking-layout">
              <ResourceCatalog
                resources={resources}
                category={category}
                selectedId={selectedResource?.id ?? null}
                onCategoryChange={setCategory}
                onSelect={setSelectedResource}
              />
              {selectedResource && (
                <SlotGrid
                  resource={selectedResource}
                  date={date}
                  slots={slots}
                  loading={loadingSlots}
                  onDateChange={setDate}
                  onRefresh={() => void loadAvailability(selectedResource.id, date)}
                  onBookSlot={setBookingSlot}
                  onJoinWaitlist={(s) => void handleJoinWaitlist(s)}
                />
              )}
            </div>
          </>
        )}

        {tab === 'bookings' && currentUser && (
          <>
            <div className="page-header">
              <div>
                <h1 className="page-title">Bookings, Waitlist & Audit Trails</h1>
                <p className="page-subtitle">
                  Evaluate live refund/penalty tiers, move slots atomically, and inspect lifecycle events.
                </p>
              </div>
            </div>
            <MyBookings
              bookings={bookings}
              waitlist={waitlist}
              currentUser={currentUser}
              showAll={showAllBookings}
              onToggleScope={setShowAllBookings}
              onCancelClick={setCancelTarget}
              onRescheduleClick={setRescheduleTarget}
              onTransition={(b, a) => void handleTransition(b, a)}
            />
          </>
        )}

        {tab === 'race' && (
          <>
            <div className="page-header">
              <div>
                <h1 className="page-title">Concurrency Verification</h1>
                <p className="page-subtitle">
                  Stress-test the exact-once booking guarantee under parallel bursts.
                </p>
              </div>
            </div>
            <RaceLab
              resources={resources}
              onComplete={() => {
                if (selectedResource) void loadAvailability(selectedResource.id, date);
                void loadAdmin(rangeDays);
              }}
            />
          </>
        )}

        {tab === 'admin' && (
          <>
            <div className="page-header">
              <div>
                <h1 className="page-title">Admin Utilization & Conflict Reporting</h1>
                <p className="page-subtitle">
                  Track space occupancy, cancellation economics, peak demand hours, and blocked double-bookings.
                </p>
              </div>
            </div>
            <AdminDashboard report={report} rangeDays={rangeDays} onRangeChange={setRangeDays} />
          </>
        )}

        {tab === 'queue' && currentUser && (
          <>
            <div className="page-header">
              <div>
                <h1 className="page-title">Background Email & Reminder Queue</h1>
                <p className="page-subtitle">
                  Persistent transactional job queue with exponential backoff retries, dead-letter recovery, and live outbox preview.
                </p>
              </div>
            </div>
            <QueueInspector
              health={queueHealth}
              jobs={jobs}
              outbox={outbox}
              simulatingFailure={simulatingFailure}
              currentUser={currentUser}
              onRefresh={() => void loadQueue()}
              onProcessNow={() => {
                void api.processQueueNow().then((res) => {
                  pushToast(`Processed ${res.summary.completed} job(s), failed ${res.summary.failed}`, 'info');
                  void loadQueue();
                });
              }}
              onFastForward={() => {
                void api.fastForwardReminders().then((res) => {
                  pushToast(`Fast-forwarded ${res.pulled} reminder(s) & sent ${res.summary.completed}.`, 'success');
                  void loadQueue();
                });
              }}
              onToggleFail={(enabled) => {
                void api.setSimulateFailure(enabled).then(() => {
                  pushToast(`Simulated SMTP failure ${enabled ? 'enabled' : 'disabled'}`, enabled ? 'error' : 'success');
                  void loadQueue();
                });
              }}
              onRetry={(id) => {
                void api
                  .retryJob(id)
                  .then(() => {
                    pushToast(`Queued job ${id} for immediate retry`, 'success');
                    void loadQueue();
                  })
                  .catch((err) => pushToast(err instanceof Error ? err.message : 'Retry failed', 'error'));
              }}
            />
          </>
        )}
      </main>

      <footer className="footer">
        SlotGuard Scheduler · React/TypeScript + Express + node:sqlite (WAL + BEGIN IMMEDIATE + Triggers) + Persistent Reminder Queue
      </footer>

      {bookingSlot && selectedResource && (
        <BookingModal
          resource={selectedResource}
          slot={bookingSlot}
          onClose={() => setBookingSlot(null)}
          onSubmit={handleCreateBooking}
        />
      )}

      {cancelTarget && currentUser && (
        <CancelModal
          booking={cancelTarget}
          currentUser={currentUser}
          onClose={() => setCancelTarget(null)}
          onConfirm={handleCancelBooking}
        />
      )}

      {rescheduleTarget && (
        <RescheduleDrawer
          booking={rescheduleTarget}
          onClose={() => setRescheduleTarget(null)}
          onReschedule={handleReschedule}
        />
      )}

      <ToastStack toasts={toasts} />
    </div>
  );
}
