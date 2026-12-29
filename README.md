# SlotGuard — Conflict-Aware Slot Booking & Scheduler

[![CI](https://img.shields.io/badge/CI-typecheck%20%7C%20build%20%7C%20test-0f766e?style=flat-square)](.github/workflows/ci.yml)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-149eca?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522.13-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![SQLite](https://img.shields.io/badge/SQLite-WAL%20%2B%20Triggers-003b57?style=flat-square&logo=sqlite&logoColor=white)](server/src/db/migrations)

A full-stack, conflict-aware scheduling platform for **medical clinics**, **sports courts**, and **library study rooms** built with **React + TypeScript**, **Express 5**, a **relational SQL database with atomic transactions & overlap-guard triggers**, and a **persistent background email/reminder queue** with retry/backoff, dead-letter recovery, and an inspectable outbox.

---

## ✨ Key Features

| Area | What SlotGuard Ships |
| --- | --- |
| **Multi-Category Catalog** | Unified booking for **Clinics** (45–60m + 15m sanitization buffer), **Courts** (60m + 10m buffer), and **Study Rooms** (60–90m flexible). |
| **Atomic Double-Booking Defense** | Every booking runs inside `BEGIN IMMEDIATE` with half-open interval overlap math, turnaround buffers, idempotency key deduplication, **plus** database-level `BEFORE INSERT/UPDATE` triggers (`BOOKING_OVERLAP_CONFLICT`). Includes a reference [PostgreSQL GiST schema](db/postgres/schema.sql). |
| **Cancellation Rules Engine** | Tiered per-resource policies (**Free**, **Late Fee**, **Blocked**, **Admin Override**) computing live refunds, penalties, and notice windows before confirmation. Automatically cancels pending reminders and notifies waitlisted users. |
| **Atomic Reschedule & Waitlist** | Moving a booking verifies the target slot inside one transaction, bumps booking `version`, refreshes reminders, and notifies the waitlist for the vacated window. |
| **Background Email/Reminder Queue** | Persistent DB-backed job queue (`jobs` + `email_outbox`) supporting atomic claiming, stale-lock recovery, exponential backoff with jitter, dead-letter inspection, manual retry, **"Fast-Forward Due Reminders"**, and **"Simulate SMTP Failure"** toggle. |
| **Admin Reporting Dashboard** | Utilization rates per resource & category, cancellation/late-cancel/no-show rates, revenue/refund breakdown, **7×15 Peak Hours Heatmap**, blocked conflict audit log, and **CSV Export**. |
| **Interactive Race-Condition Lab** | Fire 4–32 simultaneous requests for the exact same slot straight from the UI and verify that **exactly 1** succeeds (`201 Created`) while all others cleanly return `409 Conflict`. |
| **Audit Trail & Dark/Light UI** | Every lifecycle event (`booking.created`, `booking.cancelled`, `booking.rescheduled`, `booking.checked_in`, `booking.completed`, `booking.no_show`) recorded in `booking_events`. |

---

## 🏗️ Architecture

```mermaid
flowchart LR
  UI["React 19 + TypeScript UI\n(Vite, Dark/Light Theme)"] -->|REST + x-user-id| API["Express 5 API\n(Zod Validation)"]
  API --> DOM["Atomic Booking Engine\n(BEGIN IMMEDIATE Tx)"]
  DOM --> DB[("SQLite (WAL Mode)\n+ Overlap Guard Triggers\n+ Outbox Jobs Table")]
  Worker["Background Queue Worker\n(Backoff + Stale Lock Recovery)"] <--> DB
  Worker --> Outbox["Email Outbox Sink\n(Inspectable in UI)"]
  API --> Reports["Admin Analytics\n& CSV Exporter"]
  Reports --> DB
```

### Double-Layer Concurrency Safety

1. **Transaction Layer** — `runImmediateTransaction()` acquires SQLite's write lock up front (`BEGIN IMMEDIATE`), checks `idempotency_key`, validates operating hours + buffer windows, inserts the booking, writes the audit event, and enqueues confirmation + 24h/1h reminder jobs **all in a single atomic commit**.
2. **Storage Trigger Layer** — `trg_prevent_booking_overlap_insert` and `trg_prevent_booking_overlap_update` abort overlapping `confirmed`/`checked_in` bookings even if application code is bypassed.
3. **Production Postgres Equivalent** — See [`db/postgres/schema.sql`](db/postgres/schema.sql) for native `EXCLUDE USING gist (resource_id WITH =, tstzrange(start_time, end_time, '[)') WITH &&)`.

---

## 📋 Seeded Cancellation Policies

| Policy | Free Cancel Window | Late Fee Window | Late Fee | Self-Cancel Cutoff | No-Show Fee |
| --- | --- | --- | --- | --- | --- |
| **Clinic 24h Notice** | ≥ 24h before start | 4h – 24h | 50% | < 4h (admin override only) | 100% |
| **Court Standard 12h** | ≥ 12h before start | 2h – 12h | 25% | < 2h (admin override only) | 75% |
| **Study Room Flexible** | ≥ 2h before start | 15m – 2h | 0% | < 15m | 0% |

---

## 📬 Background Queue Lifecycle

```mermaid
stateDiagram-v2
  [*] --> pending: Enqueued in booking tx
  pending --> processing: claimDueJobs()
  processing --> completed: Email delivered to outbox
  processing --> failed: Transient error (exp. backoff)
  failed --> processing: Retry when run_at <= now
  processing --> dead: attempts >= max_attempts
  dead --> pending: Admin Retry
  pending --> cancelled: Booking cancelled / rescheduled
```

- **Job types:** `booking.confirmation`, `booking.reminder_24h`, `booking.reminder_1h`, `booking.cancelled`, `booking.rescheduled`, `waitlist.notified`
- **Reliability:** `dedupe_key UNIQUE`, bounded exponential backoff with jitter, stale-lock recovery for crashed workers, graceful `SIGINT`/`SIGTERM` shutdown.

---

## 🚀 Quickstart

> Requires **Node.js ≥ 22.13** (uses built-in `node:sqlite` with zero native build steps).

```bash
# 1. Clone and install dependencies
git clone https://github.com/Uddhav-byte/slotguard-scheduler.git
cd slotguard-scheduler
npm install

# 2. (Optional) Customize environment variables
cp .env.example .env

# 3. Run API + Queue Worker (port 3001) and React UI (port 5173)
npm run dev
```

Open **http://localhost:5173** in your browser. Migrations and rich seed data (clinics, courts, study rooms, users, sample bookings, waitlist entry, conflicts, and email outbox entries) apply automatically on startup!

### Production Build

```bash
npm run build
npm start
# Serves API + built React app on http://localhost:3001
```

### Docker

```bash
docker compose up --build
```

---

## 🧪 Automated Tests

Runs unit and integration tests using Node's built-in test runner (`node:test`):

```bash
npm test
npm run typecheck
```

Coverage highlights:
- Half-open interval overlap & turnaround buffer math (`tests/time-and-policy.test.ts`)
- Database migrations & raw-SQL overlap trigger enforcement (`tests/db-triggers.test.ts`)
- **20-way concurrent race burst** proving exact 1 winner / 19 `409 Conflict` (`tests/atomic-concurrency.test.ts`)
- Idempotency key replay safety (`tests/atomic-concurrency.test.ts`)
- Cancellation policy tiers, admin override, reminder cancellation, atomic reschedule & waitlist notification (`tests/booking-lifecycle.test.ts`)
- Background queue retries, dead-letter queue, manual recovery & stale-lock reclamation (`tests/queue-worker.test.ts`)
- Admin reporting metrics & CSV export formatting (`tests/admin-reporting.test.ts`)

---

## 🔌 REST API Reference

Pass `x-user-id` header (`usr_maya`, `usr_liam`, `usr_sofia`, or `usr_admin`) to act as any seeded user.

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Health check & booking count |
| `GET` | `/api/users` | Seeded member & admin accounts |
| `GET` | `/api/policies` | Cancellation policy definitions |
| `GET` | `/api/resources?category=` | List bookable spaces |
| `POST` / `PATCH` | `/api/resources` | Create or update space *(admin)* |
| `GET` | `/api/resources/:id/availability?date=YYYY-MM-DD` | Conflict-aware slot grid for a date |
| `GET` | `/api/availability/matrix?date=YYYY-MM-DD` | Matrix across all resources |
| `GET` | `/api/bookings?mine=true` | List bookings with live cancellation preview |
| `GET` | `/api/bookings/:id` | Booking details + audit event trail |
| `POST` | `/api/bookings` | Atomic booking creation (`Idempotency-Key` supported) |
| `POST` | `/api/bookings/:id/cancel` | Policy-enforced cancellation (supports `adminOverride`) |
| `POST` | `/api/bookings/:id/reschedule` | Atomic move + reminder refresh + waitlist alert |
| `POST` | `/api/bookings/:id/check-in` | Mark booking checked in |
| `POST` | `/api/bookings/:id/complete` | Mark booking completed |
| `POST` | `/api/bookings/:id/no-show` | Apply no-show fee *(admin)* |
| `GET` / `POST` | `/api/waitlist` | View or join a booked slot's waitlist |
| `POST` | `/api/lab/race-test` | Execute N-way parallel double-booking race test |
| `GET` | `/api/admin/reports?days=30` | Utilization, cancellation, heatmap & conflict report |
| `GET` | `/api/admin/reports/export.csv?days=30` | Download report as CSV |
| `GET` | `/api/admin/queue` | Queue health, jobs, and inspectable email outbox |
| `POST` | `/api/admin/queue/process-now` | Trigger immediate worker tick |
| `POST` | `/api/admin/queue/fast-forward-reminders` | Pull pending reminders to now & dispatch |
| `POST` | `/api/admin/queue/jobs/:id/retry` | Retry failed/dead job *(admin)* |
| `POST` | `/api/admin/queue/simulate-failure` | Toggle simulated transient SMTP failure |

---

## 📁 Project Structure

```text
slotguard-scheduler/
├── shared/                   # Shared TS types & half-open interval time helpers
├── db/postgres/schema.sql    # Production PostgreSQL DDL (GiST exclusion constraint)
├── server/src/
│   ├── db/                   # SQLite WAL manager, SQL migrations, overlap triggers, seed
│   ├── domain/               # Atomic booking, cancellation, reschedule, waitlist, race lab
│   ├── queue/                # Templates, transactional repo, claimer, worker, outbox sink
│   ├── reporting/            # Utilization analytics, peak-hour heatmap, CSV export
│   └── api/                  # Express 5 routes, user context & structured error middleware
├── src/
│   ├── components/           # ResourceCatalog, SlotGrid, Modals, RaceLab, Admin, Queue
│   ├── lib/api.ts            # Typed API client wrapper
│   └── styles/               # Design tokens, responsive layouts, light/dark themes
├── tests/                    # Automated node:test unit & integration test suite
└── docs/architecture.md      # Deep dive on locking, triggers, and outbox guarantees
```

---

## 📄 License

MIT © [Uddhav-byte](https://github.com/Uddhav-byte)
