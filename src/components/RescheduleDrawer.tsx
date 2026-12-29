import { useEffect, useState } from 'react';
import type { Booking, SlotAvailability } from '../../shared/types';
import { api } from '../lib/api';
import { Modal } from './Modal';

export function RescheduleDrawer({
  booking,
  onClose,
  onReschedule,
}: {
  booking: Booking;
  onClose: () => void;
  onReschedule: (slot: SlotAvailability, reason: string) => Promise<void>;
}) {
  const [date, setDate] = useState(booking.startTime.slice(0, 10));
  const [slots, setSlots] = useState<SlotAvailability[]>([]);
  const [selected, setSelected] = useState<SlotAvailability | null>(null);
  const [reason, setReason] = useState('Moving to a better time');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setLoading(true);
    setSelected(null);
    api
      .getAvailability(booking.resourceId, date)
      .then((res) => setSlots(res.slots.filter((s) => s.status === 'available')))
      .finally(() => setLoading(false));
  }, [booking.resourceId, date]);

  return (
    <Modal title="Reschedule Booking" onClose={onClose}>
      <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--text-secondary)' }}>
        Atomic move for <strong>{booking.title}</strong>. Old reminders are cancelled and the vacated slot notifies waitlisted users.
      </p>

      <div className="field">
        <label htmlFor="resched-date">Target date</label>
        <input
          id="resched-date"
          type="date"
          className="input"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </div>

      <div className="field">
        <label>Available slots</label>
        {loading ? (
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Checking slots…</span>
        ) : slots.length === 0 ? (
          <span style={{ fontSize: 12, color: 'var(--warn)' }}>No open slots on this date.</span>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {slots.map((s) => (
              <button
                key={s.startTime}
                type="button"
                className={`pill ${selected?.startTime === s.startTime ? 'active' : ''}`}
                onClick={() => setSelected(s)}
              >
                {s.label.replace(' UTC', '')}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="field">
        <label htmlFor="resched-reason">Reason</label>
        <input
          id="resched-reason"
          className="input"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </div>

      <div className="modal-footer">
        <button className="btn" onClick={onClose}>
          Close
        </button>
        <button
          className="btn btn-primary"
          disabled={!selected}
          onClick={() => selected && onReschedule(selected, reason)}
        >
          Move atomically
        </button>
      </div>
    </Modal>
  );
}
