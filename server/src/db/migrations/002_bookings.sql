CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  resource_id TEXT NOT NULL REFERENCES resources(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('confirmed', 'checked_in', 'completed', 'cancelled', 'no_show')),
  price_cents INTEGER NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
  refund_cents INTEGER NOT NULL DEFAULT 0 CHECK (refund_cents >= 0),
  penalty_cents INTEGER NOT NULL DEFAULT 0 CHECK (penalty_cents >= 0),
  cancellation_tier TEXT CHECK (cancellation_tier IN ('free', 'late_fee', 'blocked', 'admin_override')),
  cancellation_reason TEXT,
  cancelled_at TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (end_time > start_time)
);

CREATE INDEX IF NOT EXISTS idx_bookings_resource_time
  ON bookings(resource_id, start_time, end_time)
  WHERE status IN ('confirmed', 'checked_in', 'completed');

CREATE INDEX IF NOT EXISTS idx_bookings_user_start ON bookings(user_id, start_time DESC);
CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status);

CREATE TABLE IF NOT EXISTS booking_events (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  actor_id TEXT REFERENCES users(id),
  event_type TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_booking_events_booking ON booking_events(booking_id, created_at ASC);

CREATE TABLE IF NOT EXISTS waitlist_entries (
  id TEXT PRIMARY KEY,
  resource_id TEXT NOT NULL REFERENCES resources(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('waiting', 'notified', 'booked', 'expired')),
  notified_at TEXT,
  created_at TEXT NOT NULL,
  CHECK (end_time > start_time)
);

CREATE INDEX IF NOT EXISTS idx_waitlist_slot
  ON waitlist_entries(resource_id, start_time, end_time, status);

CREATE TABLE IF NOT EXISTS conflict_attempts (
  id TEXT PRIMARY KEY,
  resource_id TEXT NOT NULL REFERENCES resources(id),
  user_id TEXT REFERENCES users(id),
  requested_start TEXT NOT NULL,
  requested_end TEXT NOT NULL,
  reason TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'api',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_conflict_attempts_created ON conflict_attempts(created_at DESC);
