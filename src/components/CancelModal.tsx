import { useState } from 'react';
import type { Booking, User } from '../../shared/types';
import { formatCurrency } from '../../shared/time';
import { Modal } from './Modal';

export function CancelModal({
  booking,
  currentUser,
  onClose,
  onConfirm,
}: {
  booking: Booking;
  currentUser: User;
  onClose: () => void;
  onConfirm: (params: { reason: string; adminOverride: boolean }) => Promise<void>;
}) {
  const [reason, setReason] = useState('Schedule changed');
  const [adminOverride, setAdminOverride] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const preview = booking.cancellationPreview;
  const isAdmin = currentUser.role === 'admin';
  const effectiveBlocked = preview ? !preview.allowed && !adminOverride : false;

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await onConfirm({ reason, adminOverride });
    } finally {
      setSubmitting(false);
    }
  }

  const calloutClass =
    preview?.tier === 'free' || adminOverride
      ? 'callout-success'
      : preview?.tier === 'late_fee'
        ? 'callout-warn'
        : 'callout-danger';

  return (
    <Modal title="Cancel Booking" onClose={onClose}>
      <form onSubmit={handleConfirm}>
        <p style={{ margin: '0 0 12px', fontSize: 13 }}>
          <strong>{booking.title}</strong> on {booking.resourceName} ({booking.startTime.slice(0, 10)})
        </p>

        {preview && (
          <div className={`callout ${calloutClass}`}>
            <div style={{ fontWeight: 600, marginBottom: 4 }}>
              Policy tier: {(adminOverride ? 'admin_override' : preview.tier).replace('_', ' ').toUpperCase()}
            </div>
            <div>{adminOverride ? 'Admin override grants full 100% refund.' : preview.explanation}</div>
            <div style={{ marginTop: 6, fontSize: 12 }}>
              Estimated refund:{' '}
              <strong>{formatCurrency(adminOverride ? booking.priceCents : preview.refundCents)}</strong> · Fee:{' '}
              <strong>{formatCurrency(adminOverride ? 0 : preview.penaltyCents)}</strong>
            </div>
          </div>
        )}

        <div className="field">
          <label htmlFor="cancel-reason">Cancellation reason</label>
          <input
            id="cancel-reason"
            className="input"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
          />
        </div>

        {isAdmin && preview && (!preview.allowed || preview.penaltyCents > 0) && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, marginBottom: 12 }}>
            <input
              type="checkbox"
              checked={adminOverride}
              onChange={(e) => setAdminOverride(e.target.checked)}
            />
            Apply Admin Override (waive fee / bypass notice window)
          </label>
        )}

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Keep booking
          </button>
          <button type="submit" className="btn btn-danger" disabled={submitting || effectiveBlocked}>
            {submitting ? 'Cancelling…' : 'Confirm cancellation'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
