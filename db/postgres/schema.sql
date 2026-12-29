-- Production PostgreSQL Reference Schema for SlotGuard Scheduler
-- Highlights native GiST exclusion constraints for zero-race-condition
-- non-overlapping slot enforcement at the storage engine level.

CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('member', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE cancellation_policies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  free_cancel_hours NUMERIC(6, 2) NOT NULL CHECK (free_cancel_hours >= 0),
  late_cancel_hours NUMERIC(6, 2) NOT NULL CHECK (late_cancel_hours >= 0),
  min_cancel_hours NUMERIC(6, 2) NOT NULL CHECK (min_cancel_hours >= 0),
  late_fee_percent INTEGER NOT NULL CHECK (late_fee_percent BETWEEN 0 AND 100),
  no_show_fee_percent INTEGER NOT NULL CHECK (no_show_fee_percent BETWEEN 0 AND 100)
);

CREATE TABLE resources (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('clinic', 'court', 'study_room')),
  location TEXT NOT NULL,
  description TEXT NOT NULL,
  capacity INTEGER NOT NULL CHECK (capacity >= 1),
  slot_duration_minutes INTEGER NOT NULL CHECK (slot_duration_minutes BETWEEN 15 AND 480),
  buffer_minutes INTEGER NOT NULL DEFAULT 0 CHECK (buffer_minutes BETWEEN 0 AND 120),
  open_hour INTEGER NOT NULL CHECK (open_hour BETWEEN 0 AND 23),
  close_hour INTEGER NOT NULL CHECK (close_hour BETWEEN 1 AND 24 AND close_hour > open_hour),
  price_cents INTEGER NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
  amenities JSONB NOT NULL DEFAULT '[]'::jsonb,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  policy_id TEXT NOT NULL REFERENCES cancellation_policies(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE bookings (
  id TEXT PRIMARY KEY,
  resource_id TEXT NOT NULL REFERENCES resources(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('confirmed', 'checked_in', 'completed', 'cancelled', 'no_show')),
  price_cents INTEGER NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
  refund_cents INTEGER NOT NULL DEFAULT 0 CHECK (refund_cents >= 0),
  penalty_cents INTEGER NOT NULL DEFAULT 0 CHECK (penalty_cents >= 0),
  cancellation_tier TEXT CHECK (cancellation_tier IN ('free', 'late_fee', 'blocked', 'admin_override')),
  cancellation_reason TEXT,
  cancelled_at TIMESTAMPTZ,
  idempotency_key TEXT NOT NULL UNIQUE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_time > start_time),
  -- Atomic storage-level exclusion constraint:
  -- Guarantees two active bookings for the same resource can never overlap.
  CONSTRAINT bookings_no_overlap
    EXCLUDE USING gist (
      resource_id WITH =,
      tstzrange(start_time, end_time, '[)') WITH &&
    )
    WHERE (status IN ('confirmed', 'checked_in'))
);

-- Transactional job queue using SELECT ... FOR UPDATE SKIP LOCKED
CREATE TABLE jobs (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  dedupe_key TEXT UNIQUE,
  booking_id TEXT REFERENCES bookings(id) ON DELETE SET NULL,
  payload JSONB NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'dead', 'cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 4,
  run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_at TIMESTAMPTZ,
  locked_by TEXT,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_jobs_ready ON jobs (status, run_at) WHERE status IN ('pending', 'failed');
