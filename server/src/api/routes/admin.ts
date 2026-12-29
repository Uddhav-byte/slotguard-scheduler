import { Router } from 'express';
import type { SqliteDb } from '../../db/connection.js';
import {
  getQueueHealth,
  listJobs,
  listOutboxEmails,
  retryJobNow,
} from '../../queue/inspector.js';
import { fastForwardPendingReminders } from '../../queue/reminder-materializer.js';
import type { EmailTransport } from '../../queue/transport.js';
import type { BackgroundQueueWorker } from '../../queue/worker.js';
import { buildAdminReport } from '../../reporting/analytics.js';
import { renderReportCsv } from '../../reporting/heatmap-csv.js';
import { requireAdmin } from '../middleware.js';

export function createAdminRouter(
  db: SqliteDb,
  worker: BackgroundQueueWorker,
  transport: EmailTransport,
): Router {
  const router = Router();

  router.get('/admin/reports', (req, res) => {
    const rangeDays = Math.min(365, Math.max(1, Number(req.query.days ?? 30)));
    const report = buildAdminReport(db, rangeDays);
    res.json(report);
  });

  router.get('/admin/reports/export.csv', (req, res) => {
    const rangeDays = Math.min(365, Math.max(1, Number(req.query.days ?? 30)));
    const report = buildAdminReport(db, rangeDays);
    const csv = renderReportCsv(report);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="slotguard-report-${rangeDays}d.csv"`,
    );
    res.send(csv);
  });

  router.get('/admin/queue', (req, res) => {
    const status = req.query.status as string | undefined;
    res.json({
      health: getQueueHealth(db),
      jobs: listJobs(db, status),
      outbox: listOutboxEmails(db),
      simulatingFailure: transport.isSimulatingFailure(),
    });
  });

  router.post('/admin/queue/process-now', async (_req, res) => {
    const summary = await worker.tick();
    res.json({ summary, health: getQueueHealth(db) });
  });

  router.post('/admin/queue/fast-forward-reminders', async (_req, res) => {
    const pulled = fastForwardPendingReminders(db);
    const summary = await worker.tick();
    res.json({ pulled, summary, health: getQueueHealth(db) });
  });

  router.post('/admin/queue/jobs/:id/retry', requireAdmin, (req, res) => {
    const job = retryJobNow(db, String(req.params.id));
    res.json({ job });
  });

  router.post('/admin/queue/simulate-failure', (req, res) => {
    const enabled = Boolean(req.body?.enabled);
    transport.setSimulateFailure(enabled);
    res.json({ simulatingFailure: transport.isSimulatingFailure() });
  });

  return router;
}
