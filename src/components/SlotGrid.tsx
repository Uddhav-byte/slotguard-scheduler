import { BellRing, Calendar, CheckCircle2, Clock, RefreshCw } from 'lucide-react';
import type { Resource, SlotAvailability } from '../../shared/types';
import { formatCurrency } from '../../shared/time';

export function SlotGrid({
  resource,
  date,
  slots,
  loading,
  onDateChange,
  onRefresh,
  onBookSlot,
  onJoinWaitlist,
}: {
  resource: Resource;
  date: string;
  slots: SlotAvailability[];
  loading: boolean;
  onDateChange: (nextDate: string) => void;
  onRefresh: () => void;
  onBookSlot: (slot: SlotAvailability) => void;
  onJoinWaitlist: (slot: SlotAvailability) => void;
}) {
  const availableCount = slots.filter((s) => s.status === 'available').length;
  const bookedCount = slots.filter((s) => s.status === 'booked').length;

  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 19 }}>{resource.name}</h2>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
            {resource.location} · Open {String(resource.openHour).padStart(2, '0')}:00–{String(resource.closeHour).padStart(2, '0')}:00 UTC ·{' '}
            {resource.priceCents === 0 ? 'Free' : formatCurrency(resource.priceCents)} / slot
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Calendar size={15} color="var(--text-muted)" />
          <input
            type="date"
            className="input"
            value={date}
            onChange={(e) => onDateChange(e.target.value)}
            aria-label="Select booking date"
          />
          <button className="btn btn-icon" onClick={onRefresh} title="Refresh availability">
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {resource.policy && (
        <div className="callout callout-info" style={{ marginTop: 14 }}>
          <strong>{resource.policy.name}:</strong> {resource.policy.description}
        </div>
      )}

      <div style={{ display: 'flex', gap: 14, fontSize: 12, color: 'var(--text-muted)', marginBottom: 14, flexWrap: 'wrap' }}>
        <span>
          <strong style={{ color: 'var(--accent-text)' }}>{availableCount}</strong> available
        </span>
        <span>
          <strong style={{ color: 'var(--danger)' }}>{bookedCount}</strong> booked
        </span>
        <span>
          Turnaround buffer: <strong>{resource.bufferMinutes} min</strong>
        </span>
      </div>

      {loading ? (
        <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>Loading live availability…</p>
      ) : (
        <div className="slot-grid">
          {slots.map((slot) => {
            const isAvailable = slot.status === 'available';
            const isBooked = slot.status === 'booked';
            return (
              <button
                key={slot.startTime}
                className={`slot-btn ${slot.status}`}
                disabled={slot.status === 'buffer' || slot.status === 'past'}
                onClick={() => (isAvailable ? onBookSlot(slot) : isBooked ? onJoinWaitlist(slot) : undefined)}
              >
                <span className="slot-time">{slot.label.replace(' UTC', '')}</span>
                <span className="slot-status" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  {isAvailable && (
                    <>
                      <CheckCircle2 size={12} color="var(--accent)" /> Available
                    </>
                  )}
                  {isBooked && (
                    <>
                      <BellRing size={12} color="var(--danger)" /> Booked · Waitlist
                    </>
                  )}
                  {slot.status === 'buffer' && (
                    <>
                      <Clock size={12} color="var(--warn)" /> Buffer window
                    </>
                  )}
                  {slot.status === 'past' && 'Past slot'}
                </span>
                {isBooked && slot.bookedByName && (
                  <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>by {slot.bookedByName}</span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {resource.amenities.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 18 }}>
          {resource.amenities.map((a) => (
            <span key={a} className="badge badge-neutral">
              {a}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
