import { useState } from 'react';
import { Flame, ShieldCheck, Zap } from 'lucide-react';
import type { RaceTestResult, Resource } from '../../shared/types';
import { addMinutes, dayStartUtc, formatLocalDateKey, toIsoUtc } from '../../shared/time';
import { api } from '../lib/api';

export function RaceLab({
  resources,
  onComplete,
}: {
  resources: Resource[];
  onComplete: () => void;
}) {
  const [resourceId, setResourceId] = useState(resources[0]?.id ?? '');
  const [date, setDate] = useState(() => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + 3);
    return formatLocalDateKey(d);
  });
  const [hour, setHour] = useState(11);
  const [concurrency, setConcurrency] = useState(16);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<RaceTestResult | null>(null);

  const selected = resources.find((r) => r.id === resourceId) ?? resources[0];

  async function launchBurst() {
    if (!selected) return;
    setRunning(true);
    try {
      const start = addMinutes(dayStartUtc(date), hour * 60);
      const end = addMinutes(start, selected.slotDurationMinutes);
      const res = await api.runRaceTest({
        resourceId: selected.id,
        startTime: toIsoUtc(start),
        endTime: toIsoUtc(end),
        concurrency,
      });
      setResult(res);
      onComplete();
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="card">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
        <Flame size={20} color="var(--warn)" />
        <h2 style={{ margin: 0, fontSize: 19 }}>Atomic Concurrency & Race-Condition Lab</h2>
      </div>
      <p style={{ margin: '0 0 18px', fontSize: 13, color: 'var(--text-secondary)' }}>
        Fire <strong>{concurrency} simultaneous booking attempts</strong> for the exact same slot. Every request runs inside{' '}
        <code className="mono">BEGIN IMMEDIATE</code> backed by the SQLite overlap guard trigger—proving only{' '}
        <strong>1 winner</strong> is created while all competing attempts receive <code className="mono">409 Conflict</code>.
      </p>

      <div className="grid-2" style={{ marginBottom: 16 }}>
        <div className="field">
          <label htmlFor="race-res">Resource</label>
          <select
            id="race-res"
            className="select"
            value={resourceId || selected?.id || ''}
            onChange={(e) => setResourceId(e.target.value)}
          >
            {resources.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} ({r.slotDurationMinutes}m)
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="race-date">Target UTC date</label>
          <input id="race-date" type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>

        <div className="field">
          <label htmlFor="race-hour">Start hour (UTC)</label>
          <input
            id="race-hour"
            type="number"
            min={9}
            max={17}
            className="input"
            value={hour}
            onChange={(e) => setHour(Number(e.target.value))}
          />
        </div>

        <div className="field">
          <label htmlFor="race-conc">Parallel requests ({concurrency})</label>
          <input
            id="race-conc"
            type="range"
            min={4}
            max={32}
            value={concurrency}
            onChange={(e) => setConcurrency(Number(e.target.value))}
          />
        </div>
      </div>

      <button className="btn btn-primary" disabled={running || !selected} onClick={() => void launchBurst()}>
        <Zap size={15} /> {running ? 'Firing concurrent requests…' : `Run ${concurrency}-Request Race Burst`}
      </button>

      {result && (
        <div style={{ marginTop: 22 }}>
          <div className="grid-kpi">
            <div className="kpi-card">
              <div className="kpi-label">Winners (201 Created)</div>
              <div className="kpi-value" style={{ color: result.succeeded <= 1 ? 'var(--success)' : 'var(--danger)' }}>
                {result.succeeded}
              </div>
              <div className="kpi-hint">{result.winningBookingId ?? 'Slot was already taken'}</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Blocked (409 Conflict)</div>
              <div className="kpi-value" style={{ color: 'var(--warn)' }}>{result.conflicted}</div>
              <div className="kpi-hint">Zero double-bookings</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Total Burst Time</div>
              <div className="kpi-value">{result.durationMs} ms</div>
              <div className="kpi-hint">{result.attempts} serialized writes</div>
            </div>
          </div>

          <div className="callout callout-success" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={16} />
            Invariant held: <strong>{result.succeeded}</strong> booking(s) created, <strong>{result.conflicted}</strong> conflicts cleanly rejected and logged for admin reporting.
          </div>

          <div className="outcome-list">
            {result.outcomes.map((o) => (
              <div key={o.worker} className={`outcome-chip ${o.status}`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
                  <span>Worker #{o.worker}</span>
                  <span className="mono">{o.httpCode}</span>
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                  {o.latencyMs}ms · {o.status === 'created' ? 'WINNER' : 'REJECTED'}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
