import { useState } from 'react';
import { CalendarClock, CheckCircle, History, XCircle } from 'lucide-react';
import type { Booking, BookingEvent, User, WaitlistEntry } from '../../shared/types';
import { formatCurrency, formatUtcTimeRange } from '../../shared/time';
import { api } from '../lib/api';
import { Modal } from './Modal';

export function MyBookings({
  bookings,
  waitlist,
  currentUser,
  showAll,
  onToggleScope,
  onCancelClick,
  onRescheduleClick,
  onTransition,
}: {
  bookings: Booking[];
  waitlist: WaitlistEntry[];
  currentUser: User;
  showAll: boolean;
  onToggleScope: (all: boolean) => void;
  onCancelClick: (booking: Booking) => void;
  onRescheduleClick: (booking: Booking) => void;
  onTransition: (booking: Booking, action: 'check-in' | 'complete' | 'no-show') => void;
}) {
  const [auditBooking, setAuditBooking] = useState<Booking | null>(null);
  const [events, setEvents] = useState<BookingEvent[]>([]);

  async function openAudit(b: Booking) {
    setAuditBooking(b);
    const res = await api.getBookingDetail(b.id);
    setEvents(res.events);
  }

  const statusBadge = (status: Booking['status']) => {
    switch (status) {
      case 'confirmed': return 'badge-teal';
      case 'checked_in': return 'badge-info';
      case 'completed': return 'badge-success';
      case 'cancelled': return 'badge-danger';
      case 'no_show': return 'badge-warn';
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
          <h3 className="card-title" style={{ margin: 0 }}>
            {showAll ? 'All System Bookings' : `Bookings for ${currentUser.name}`}
          </h3>
          <div className="filter-pills" style={{ margin: 0 }}>
            <button className={`pill ${!showAll ? 'active' : ''}`} onClick={() => onToggleScope(false)}>
              My Bookings
            </button>
            <button className={`pill ${showAll ? 'active' : ''}`} onClick={() => onToggleScope(true)}>
              All Users
            </button>
          </div>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Booking</th>
                <th>When (UTC)</th>
                <th>Status</th>
                <th>Price / Policy</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {bookings.map((b) => (
                <tr key={b.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{b.title}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {b.resourceName} · {b.userName}
                    </div>
                  </td>
                  <td className="mono" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                    {b.startTime.slice(0, 10)}
                    <div style={{ color: 'var(--text-muted)' }}>
                      {formatUtcTimeRange(b.startTime, b.endTime).replace(' UTC', '')}
                    </div>
                  </td>
                  <td>
                    <span className={`badge ${statusBadge(b.status)}`}>{b.status.replace('_', ' ')}</span>
                    {b.cancellationTier && (
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>
                        tier: {b.cancellationTier.replace('_', ' ')}
                      </div>
                    )}
                  </td>
                  <td style={{ fontSize: 12 }}>
                    <div>{b.priceCents === 0 ? 'Free' : formatCurrency(b.priceCents)}</div>
                    {b.status === 'confirmed' && b.cancellationPreview && (
                      <span
                        className={`badge ${
                          b.cancellationPreview.tier === 'free'
                            ? 'badge-success'
                            : b.cancellationPreview.tier === 'late_fee'
                              ? 'badge-warn'
                              : 'badge-danger'
                        }`}
                        style={{ marginTop: 4 }}
                      >
                        Cancel: {b.cancellationPreview.tier.replace('_', ' ')}
                      </span>
                    )}
                    {(b.refundCents > 0 || b.penaltyCents > 0) && (
                      <div style={{ color: 'var(--text-muted)', marginTop: 3 }}>
                        Refund {formatCurrency(b.refundCents)} · Fee {formatCurrency(b.penaltyCents)}
                      </div>
                    )}
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {b.status === 'confirmed' && (
                        <>
                          <button className="btn btn-sm" onClick={() => onTransition(b, 'check-in')}>
                            <CheckCircle size={12} /> Check in
                          </button>
                          <button className="btn btn-sm" onClick={() => onRescheduleClick(b)}>
                            <CalendarClock size={12} /> Move
                          </button>
                          <button className="btn btn-sm btn-danger" onClick={() => onCancelClick(b)}>
                            <XCircle size={12} /> Cancel
                          </button>
                          {currentUser.role === 'admin' && (
                            <button className="btn btn-sm" onClick={() => onTransition(b, 'no-show')}>
                              No-show
                            </button>
                          )}
                        </>
                      )}
                      {b.status === 'checked_in' && (
                        <button className="btn btn-sm btn-primary" onClick={() => onTransition(b, 'complete')}>
                          Complete
                        </button>
                      )}
                      <button className="btn btn-sm" onClick={() => void openAudit(b)}>
                        <History size={12} /> Audit
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {bookings.length === 0 && (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 24 }}>
                    No bookings found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h3 className="card-title">Active Waitlist Entries ({waitlist.length})</h3>
        {waitlist.length === 0 ? (
          <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>
            Click any booked slot in the catalog to join its waitlist.
          </p>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>Resource</th>
                <th>User</th>
                <th>Requested Window</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {waitlist.map((w) => (
                <tr key={w.id}>
                  <td>{w.resourceName}</td>
                  <td>{w.userName}</td>
                  <td className="mono" style={{ fontSize: 12 }}>
                    {w.startTime.slice(0, 10)} · {formatUtcTimeRange(w.startTime, w.endTime).replace(' UTC', '')}
                  </td>
                  <td>
                    <span className={`badge ${w.status === 'notified' ? 'badge-success' : 'badge-info'}`}>
                      {w.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {auditBooking && (
        <Modal title={`Audit Trail · ${auditBooking.id}`} onClose={() => setAuditBooking(null)}>
          <p style={{ margin: '0 0 10px', fontSize: 13 }}>
            <strong>{auditBooking.title}</strong> · idempotency key{' '}
            <code className="mono">{auditBooking.idempotencyKey}</code>
          </p>
          <div className="timeline">
            {events.map((ev) => (
              <div key={ev.id} className="timeline-item">
                <strong>{ev.eventType}</strong>{' '}
                <span style={{ color: 'var(--text-muted)' }}>
                  by {ev.actorName ?? 'system'} · {ev.createdAt.replace('T', ' ').slice(0, 19)} UTC
                </span>
                <pre
                  className="mono"
                  style={{
                    margin: '4px 0 0',
                    padding: 8,
                    background: 'var(--bg-subtle)',
                    borderRadius: 6,
                    fontSize: 11,
                    overflowX: 'auto',
                  }}
                >
                  {JSON.stringify(ev.detail, null, 2)}
                </pre>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}
