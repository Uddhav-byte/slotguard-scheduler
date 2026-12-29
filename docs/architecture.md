# SlotGuard Architecture Deep Dive

## 1. Double-Layer Conflict Prevention

SlotGuard defends against double-bookings at **two independent layers**:

1. **Application Transaction Layer (`BEGIN IMMEDIATE`)**:
   - Before checking availability, the booking service acquires SQLite's `RESERVED` write lock via `BEGIN IMMEDIATE`.
   - It verifies idempotency key deduplication, resource status, operating hours, exact overlap (`[aStart, aEnd) && [bStart, bEnd)`), and resource-specific turnaround buffer windows.
   - Only inside that same atomic transaction does it insert the booking, write the audit trail event (`booking_events`), and enqueue transactional outbox jobs (`jobs`).
2. **Storage Engine Guardrail (SQLite Triggers / PostgreSQL GiST)**:
   - Even if a script bypasses the service layer and runs raw SQL, `trg_prevent_booking_overlap_insert` and `trg_prevent_booking_overlap_update` abort overlapping active rows with `BOOKING_OVERLAP_CONFLICT`.
   - For multi-node PostgreSQL deployments, [`db/postgres/schema.sql`](../db/postgres/schema.sql) defines the exact equivalent using `EXCLUDE USING gist (resource_id WITH =, tstzrange(start_time, end_time, '[)') WITH &&)`.

## 2. Transactional Outbox & Reminder Queue

All notifications are written to the relational `jobs` table **inside the booking transaction**:

- **Atomic enqueue**: No lost emails if the process crashes right after booking creation.
- **Deduplication**: `dedupe_key UNIQUE` guarantees a booking version never enqueues duplicate reminders.
- **Safe worker claiming**: `claimDueJobs()` runs in `BEGIN IMMEDIATE` and stamps `locked_at` + `locked_by`.
- **Stale-lock recovery**: `recoverStaleLocks()` releases orphaned jobs if a worker terminates mid-send.
- **Retries & Dead-Letter**: Transient SMTP failures apply exponential backoff with jitter until `max_attempts`, then move to `dead` for admin inspection and one-click retry.
- **Automatic cancellation**: Cancelling or rescheduling a booking cancels superseded `booking.reminder_*` jobs in the same transaction.
