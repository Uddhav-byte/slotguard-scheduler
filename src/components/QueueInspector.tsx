import { AlertTriangle, FastForward, Mail, Play, RefreshCw, RotateCcw } from 'lucide-react';
import type { JobRecord, JobStatus, OutboxEmail, User } from '../../shared/types';

export function QueueInspector({
  health,
  jobs,
  outbox,
  simulatingFailure,
  currentUser,
  onProcessNow,
  onFastForward,
  onToggleFail,
  onRetry,
  onRefresh,
}: {
  health: Record<JobStatus, number>;
  jobs: JobRecord[];
  outbox: OutboxEmail[];
  simulatingFailure: boolean;
  currentUser: User;
  onProcessNow: () => void;
  onFastForward: () => void;
  onToggleFail: (enabled: boolean) => void;
  onRetry: (id: string) => void;
  onRefresh: () => void;
}) {
  const statusBadge = (s: JobStatus) => {
    switch (s) {
      case 'completed': return 'badge-success';
      case 'pending': return 'badge-info';
      case 'processing': return 'badge-violet';
      case 'failed': return 'badge-warn';
      case 'dead': return 'badge-danger';
      case 'cancelled': return 'badge-neutral';
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button className="btn btn-primary btn-sm" onClick={onProcessNow}>
              <Play size={13} /> Process Due Jobs Now
            </button>
            <button className="btn btn-sm" onClick={onFastForward}>
              <FastForward size={13} /> Fast-Forward Reminders
            </button>
            <button
              className={`btn btn-sm ${simulatingFailure ? 'btn-danger' : ''}`}
              onClick={() => onToggleFail(!simulatingFailure)}
            >
              <AlertTriangle size={13} /> {simulatingFailure ? 'SMTP Failure ON' : 'Simulate SMTP Failure'}
            </button>
          </div>
          <button className="btn btn-icon" onClick={onRefresh} title="Refresh queue">
            <RefreshCw size={14} />
          </button>
        </div>

        <div className="grid-kpi" style={{ marginTop: 16, marginBottom: 0 }}>
          {(['pending', 'processing', 'completed', 'failed', 'dead', 'cancelled'] as const).map((k) => (
            <div key={k} className="kpi-card">
              <div className="kpi-label" style={{ textTransform: 'capitalize' }}>{k}</div>
              <div className="kpi-value">{health[k] ?? 0}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3 className="card-title">Background Jobs ({jobs.length})</h3>
          <div style={{ maxHeight: 440, overflowY: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Type / Dedupe</th>
                  <th>Status</th>
                  <th>Tries</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((j) => (
                  <tr key={j.id}>
                    <td>
                      <div className="mono" style={{ fontSize: 12, fontWeight: 600 }}>{j.type}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        runAt {j.runAt.slice(0, 16).replace('T', ' ')}
                      </div>
                      {j.lastError && (
                        <div style={{ fontSize: 11, color: 'var(--danger)', marginTop: 2 }}>{j.lastError}</div>
                      )}
                    </td>
                    <td><span className={`badge ${statusBadge(j.status)}`}>{j.status}</span></td>
                    <td className="mono" style={{ fontSize: 12 }}>{j.attempts}/{j.maxAttempts}</td>
                    <td>
                      {(j.status === 'failed' || j.status === 'dead') && (
                        <button
                          className="btn btn-sm"
                          disabled={currentUser.role !== 'admin'}
                          title={currentUser.role !== 'admin' ? 'Switch to Admin to retry' : 'Retry job now'}
                          onClick={() => onRetry(j.id)}
                        >
                          <RotateCcw size={12} /> Retry
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <h3 className="card-title"><Mail size={16} /> Email Outbox Sink ({outbox.length})</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 440, overflowY: 'auto' }}>
            {outbox.map((email) => (
              <div key={email.id} className="email-preview">
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
                  <strong>{email.subject}</strong>
                  <span className={`badge ${email.status === 'sent' ? 'badge-success' : 'badge-danger'}`}>
                    {email.status === 'sent' ? 'sent' : 'failed'}
                  </span>
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>
                  To: {email.recipient} · {email.template} · {email.sentAt.slice(11, 19)} UTC
                </div>
                <div style={{ whiteSpace: 'pre-line', color: 'var(--text-secondary)' }}>{email.bodyText}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
