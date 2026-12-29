import { BarChart3, Download, ShieldAlert } from 'lucide-react';
import type { AdminReport } from '../../shared/types';
import { formatCurrency } from '../../shared/time';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HOURS = Array.from({ length: 15 }, (_, i) => i + 7);

export function AdminDashboard({
  report,
  rangeDays,
  onRangeChange,
}: {
  report: AdminReport | null;
  rangeDays: number;
  onRangeChange: (days: number) => void;
}) {
  if (!report) {
    return <div className="card">Loading admin analytics…</div>;
  }

  const heatMap = new Map<string, number>();
  let maxHeat = 1;
  for (const cell of report.peakHours) {
    heatMap.set(`${cell.dayOfWeek}:${cell.hour}`, cell.count);
    if (cell.count > maxHeat) maxHeat = cell.count;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div className="filter-pills" style={{ margin: 0 }}>
          {[7, 30, 90].map((d) => (
            <button key={d} className={`pill ${rangeDays === d ? 'active' : ''}`} onClick={() => onRangeChange(d)}>
              Last {d}d
            </button>
          ))}
        </div>
        <a className="btn btn-primary btn-sm" href={`/api/admin/reports/export.csv?days=${rangeDays}`}>
          <Download size={14} /> Export CSV
        </a>
      </div>

      <div className="grid-kpi">
        <div className="kpi-card">
          <div className="kpi-label">Total Bookings</div>
          <div className="kpi-value">{report.summary.totalBookings}</div>
          <div className="kpi-hint">{report.summary.activeBookings} active · {report.summary.completedBookings} completed</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Avg Utilization</div>
          <div className="kpi-value">{report.summary.avgUtilizationPercent}%</div>
          <div className="kpi-hint">Across {report.byResource.length} spaces</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Cancellation Rate</div>
          <div className="kpi-value">{report.summary.cancellationRatePercent}%</div>
          <div className="kpi-hint">{report.summary.lateCancellations} late · {report.summary.noShows} no-shows</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Net Revenue</div>
          <div className="kpi-value">{formatCurrency(report.summary.netRevenueCents)}</div>
          <div className="kpi-hint">Refunded {formatCurrency(report.summary.refundedCents)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Conflicts Prevented</div>
          <div className="kpi-value" style={{ color: 'var(--accent-text)' }}>{report.summary.blockedConflicts}</div>
          <div className="kpi-hint">{report.summary.waitlistWaiting} waiting on slots</div>
        </div>
      </div>

      <div className="card">
        <h3 className="card-title"><BarChart3 size={16} /> Resource Utilization & Revenue</h3>
        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Resource</th>
                <th>Category</th>
                <th>Bookings</th>
                <th>Utilization</th>
                <th>Cancelled / No-show</th>
                <th>Net Revenue</th>
              </tr>
            </thead>
            <tbody>
              {report.byResource.map((r) => (
                <tr key={r.resourceId}>
                  <td><strong>{r.resourceName}</strong></td>
                  <td><span className="badge badge-neutral">{r.category.replace('_', ' ')}</span></td>
                  <td>{r.totalBookings}</td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <div className="progress-track">
                        <div className="progress-fill" style={{ width: `${Math.min(100, Math.max(2, r.utilizationPercent * 8))}%` }} />
                      </div>
                      <span className="mono" style={{ fontSize: 12 }}>{r.utilizationPercent}%</span>
                    </div>
                  </td>
                  <td>{r.cancelledCount} / {r.noShowCount}</td>
                  <td className="mono">{formatCurrency(r.grossRevenueCents - r.refundedCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3 className="card-title">Peak Hours Heatmap (UTC)</h3>
          <div className="heatmap-grid">
            <div />
            {HOURS.map((h) => (
              <div key={h} style={{ fontSize: 10, color: 'var(--text-muted)', textAlign: 'center' }}>{h}</div>
            ))}
            {DAYS.map((day, dIdx) => (
              <div key={day} style={{ display: 'contents' }}>
                <div style={{ fontSize: 11, fontWeight: 500, color: 'var(--text-muted)' }}>{day}</div>
                {HOURS.map((h) => {
                  const val = heatMap.get(`${dIdx}:${h}`) ?? 0;
                  const intensity = val / maxHeat;
                  return (
                    <div
                      key={`${dIdx}-${h}`}
                      className="heatmap-cell"
                      title={`${day} ${h}:00 UTC — ${val} booking(s)`}
                      style={
                        val > 0
                          ? {
                              background: `rgba(15, 118, 110, ${0.22 + intensity * 0.78})`,
                              color: intensity > 0.45 ? '#fff' : 'var(--text)',
                              fontWeight: 600,
                            }
                          : undefined
                      }
                    >
                      {val > 0 ? val : ''}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <h3 className="card-title"><ShieldAlert size={16} /> Recent Blocked Conflicts</h3>
          {report.recentConflicts.length === 0 ? (
            <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No conflict attempts logged yet.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 240, overflowY: 'auto' }}>
              {report.recentConflicts.slice(0, 10).map((c) => (
                <div
                  key={c.id}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: 'var(--bg-subtle)',
                    fontSize: 12,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <strong>{c.resourceName}</strong>
                    <span className="badge badge-warn">{c.source}</span>
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {c.reason} · {c.requestedStart.slice(0, 16).replace('T', ' ')}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
