import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { openDatabase } from '../server/src/db/connection.js';
import { runMigrations } from '../server/src/db/migrate.js';
import { seedDatabase } from '../server/src/db/seed.js';
import { buildAdminReport } from '../server/src/reporting/analytics.js';
import { renderReportCsv } from '../server/src/reporting/heatmap-csv.js';

describe('Admin reporting & CSV export', () => {
  it('computes utilization, cancellation rate, conflicts, and queue health', () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    seedDatabase(db);

    const report = buildAdminReport(db, 30);
    assert.equal(report.byResource.length, 6);
    assert.ok(report.summary.totalBookings >= 10);
    assert.ok(report.summary.blockedConflicts >= 2);
    assert.ok(report.peakHours.length > 0);
    assert.equal(typeof report.queueHealth.pending, 'number');

    const csv = renderReportCsv(report);
    const lines = csv.split('\n');
    assert.equal(lines[0].startsWith('Resource ID,Resource Name,Category'), true);
    assert.equal(lines.length, 7); // header + 6 resources
    db.close();
  });
});
