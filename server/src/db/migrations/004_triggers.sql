-- Database-level conflict prevention triggers.
-- Even if application logic is bypassed, SQLite rejects overlapping active bookings
-- for the same resource. Active statuses are 'confirmed' and 'checked_in'.

DROP TRIGGER IF EXISTS trg_prevent_booking_overlap_insert;
CREATE TRIGGER trg_prevent_booking_overlap_insert
BEFORE INSERT ON bookings
WHEN NEW.status IN ('confirmed', 'checked_in')
BEGIN
  SELECT RAISE(ABORT, 'BOOKING_OVERLAP_CONFLICT')
  WHERE EXISTS (
    SELECT 1
    FROM bookings b
    WHERE b.resource_id = NEW.resource_id
      AND b.status IN ('confirmed', 'checked_in')
      AND b.start_time < NEW.end_time
      AND b.end_time > NEW.start_time
  );
END;

DROP TRIGGER IF EXISTS trg_prevent_booking_overlap_update;
CREATE TRIGGER trg_prevent_booking_overlap_update
BEFORE UPDATE OF resource_id, start_time, end_time, status ON bookings
WHEN NEW.status IN ('confirmed', 'checked_in')
BEGIN
  SELECT RAISE(ABORT, 'BOOKING_OVERLAP_CONFLICT')
  WHERE EXISTS (
    SELECT 1
    FROM bookings b
    WHERE b.resource_id = NEW.resource_id
      AND b.id <> NEW.id
      AND b.status IN ('confirmed', 'checked_in')
      AND b.start_time < NEW.end_time
      AND b.end_time > NEW.start_time
  );
END;
