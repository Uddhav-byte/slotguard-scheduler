import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import type { Resource, SlotAvailability } from '../../shared/types';
import { formatCurrency } from '../../shared/time';
import { Modal } from './Modal';

export function BookingModal({
  resource,
  slot,
  onClose,
  onSubmit,
}: {
  resource: Resource;
  slot: SlotAvailability;
  onClose: () => void;
  onSubmit: (payload: { title: string; notes: string; idempotencyKey: string }) => Promise<void>;
}) {
  const [title, setTitle] = useState(`${resource.category === 'clinic' ? 'Appointment' : 'Session'} · ${resource.name.split(' ')[0]}`);
  const [notes, setNotes] = useState('');
  const [idempotencyKey] = useState(() => `ui-${crypto.randomUUID().slice(0, 10)}`);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await onSubmit({ title, notes, idempotencyKey });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal title="Confirm Atomic Booking" onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <div className="callout callout-success" style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
          <ShieldCheck size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>{resource.name}</strong>
            <div className="mono" style={{ fontSize: 12, marginTop: 2 }}>
              {slot.startTime.slice(0, 10)} · {slot.label}
            </div>
            <div style={{ fontSize: 12, marginTop: 2 }}>
              Price: <strong>{resource.priceCents === 0 ? 'Free' : formatCurrency(resource.priceCents)}</strong> · Protected by <span className="mono">BEGIN IMMEDIATE</span> + overlap trigger
            </div>
          </div>
        </div>

        <div className="field">
          <label htmlFor="bk-title">Booking title</label>
          <input
            id="bk-title"
            className="input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            minLength={2}
          />
        </div>

        <div className="field">
          <label htmlFor="bk-notes">Notes (optional)</label>
          <textarea
            id="bk-notes"
            className="textarea"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Special requests, equipment needed, or check-in notes..."
          />
        </div>

        <div className="field">
          <label>Idempotency key (prevents duplicate submissions)</label>
          <input className="input mono" value={idempotencyKey} readOnly />
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? 'Locking slot…' : 'Confirm booking'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
