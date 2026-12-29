CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('member', 'admin')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cancellation_policies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  free_cancel_hours REAL NOT NULL CHECK (free_cancel_hours >= 0),
  late_cancel_hours REAL NOT NULL CHECK (late_cancel_hours >= 0),
  min_cancel_hours REAL NOT NULL CHECK (min_cancel_hours >= 0),
  late_fee_percent INTEGER NOT NULL CHECK (late_fee_percent BETWEEN 0 AND 100),
  no_show_fee_percent INTEGER NOT NULL CHECK (no_show_fee_percent BETWEEN 0 AND 100)
);

CREATE TABLE IF NOT EXISTS resources (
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
  amenities_json TEXT NOT NULL DEFAULT '[]',
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  policy_id TEXT NOT NULL REFERENCES cancellation_policies(id),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_resources_category_active ON resources(category, active);
