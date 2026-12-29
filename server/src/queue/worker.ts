import os from 'node:os';
import type { JobRecord } from '../../../shared/types.js';
import type { SqliteDb } from '../db/connection.js';
import { claimDueJobs, markJobCompleted, markJobFailed, recoverStaleLocks } from './claimer.js';
import { renderBookingEmail } from './templates.js';
import type { EmailTransport } from './transport.js';

export interface WorkerOptions {
  pollMs?: number;
  concurrency?: number;
  lockTimeoutMs?: number;
  workerId?: string;
  baseBackoffMs?: number;
}

export interface TickSummary {
  recoveredLocks: number;
  claimed: number;
  completed: number;
  failed: number;
  dead: number;
}

export class BackgroundQueueWorker {
  private timer: NodeJS.Timeout | null = null;
  private isTicking = false;
  private readonly workerId: string;
  private readonly pollMs: number;
  private readonly concurrency: number;
  private readonly lockTimeoutMs: number;
  private readonly baseBackoffMs?: number;

  constructor(
    private readonly db: SqliteDb,
    private readonly transport: EmailTransport,
    options: WorkerOptions = {},
  ) {
    this.workerId = options.workerId ?? `worker-${os.hostname()}-${process.pid}`;
    this.pollMs = options.pollMs ?? 2500;
    this.concurrency = options.concurrency ?? 4;
    this.lockTimeoutMs = options.lockTimeoutMs ?? 30_000;
    this.baseBackoffMs = options.baseBackoffMs;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.pollMs);
    this.timer.unref?.();
    void this.tick();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(now: Date = new Date()): Promise<TickSummary> {
    if (this.isTicking) {
      return { recoveredLocks: 0, claimed: 0, completed: 0, failed: 0, dead: 0 };
    }
    this.isTicking = true;

    const summary: TickSummary = {
      recoveredLocks: 0,
      claimed: 0,
      completed: 0,
      failed: 0,
      dead: 0,
    };

    try {
      summary.recoveredLocks = recoverStaleLocks(this.db, this.lockTimeoutMs, now);
      const jobs = claimDueJobs(this.db, this.workerId, this.concurrency, now);
      summary.claimed = jobs.length;

      for (const job of jobs) {
        try {
          await this.processJob(job);
          markJobCompleted(this.db, job.id, now);
          summary.completed += 1;
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          const result = markJobFailed(this.db, job, message, {
            now,
            baseBackoffMs: this.baseBackoffMs,
          });
          if (result === 'dead') summary.dead += 1;
          else summary.failed += 1;
        }
      }
    } finally {
      this.isTicking = false;
    }

    return summary;
  }

  private async processJob(job: JobRecord): Promise<void> {
    if (job.type === 'waitlist.notified') {
      const resourceId = String(job.payload.resourceId ?? '');
      const userId = String(job.payload.userId ?? '');
      const resource = this.db
        .prepare('SELECT name, location FROM resources WHERE id = ?')
        .get(resourceId) as { name: string; location: string } | undefined;
      const user = this.db
        .prepare('SELECT name, email FROM users WHERE id = ?')
        .get(userId) as { name: string; email: string } | undefined;
      if (!resource || !user) return;

      const rendered = renderBookingEmail(job.type, {
        userName: user.name,
        resourceName: resource.name,
        resourceLocation: resource.location,
        title: `Open slot on ${resource.name}`,
        startTime: String(job.payload.startTime),
        endTime: String(job.payload.endTime),
      });

      await this.transport.send({
        jobId: job.id,
        bookingId: null,
        recipient: user.email,
        subject: rendered.subject,
        bodyText: rendered.bodyText,
        bodyHtml: rendered.bodyHtml,
        template: job.type,
      });
      return;
    }

    const bookingId = job.bookingId ?? String(job.payload.bookingId ?? '');
    const row = this.db
      .prepare(
        `SELECT b.id, b.title, b.start_time, b.end_time, b.status,
                b.price_cents, b.refund_cents, b.penalty_cents, b.cancellation_tier, b.cancellation_reason,
                r.name AS resource_name, r.location AS resource_location,
                u.name AS user_name, u.email AS user_email
         FROM bookings b
         JOIN resources r ON r.id = b.resource_id
         JOIN users u ON u.id = b.user_id
         WHERE b.id = ?`,
      )
      .get(bookingId) as
      | {
          id: string;
          title: string;
          start_time: string;
          end_time: string;
          status: string;
          price_cents: number;
          refund_cents: number;
          penalty_cents: number;
          cancellation_tier: string | null;
          cancellation_reason: string | null;
          resource_name: string;
          resource_location: string;
          user_name: string;
          user_email: string;
        }
      | undefined;

    if (!row) return;

    // Skip stale reminders for bookings no longer active
    if (
      (job.type === 'booking.reminder_24h' || job.type === 'booking.reminder_1h') &&
      row.status !== 'confirmed'
    ) {
      return;
    }

    const rendered = renderBookingEmail(job.type, {
      userName: row.user_name,
      resourceName: row.resource_name,
      resourceLocation: row.resource_location,
      title: row.title,
      startTime: row.start_time,
      endTime: row.end_time,
      priceCents: row.price_cents,
      refundCents: Number(job.payload.refundCents ?? row.refund_cents),
      penaltyCents: Number(job.payload.penaltyCents ?? row.penalty_cents),
      tier: String(job.payload.tier ?? row.cancellation_tier ?? ''),
      reason: String(job.payload.reason ?? row.cancellation_reason ?? ''),
    });

    await this.transport.send({
      jobId: job.id,
      bookingId: row.id,
      recipient: row.user_email,
      subject: rendered.subject,
      bodyText: rendered.bodyText,
      bodyHtml: rendered.bodyHtml,
      template: job.type,
    });
  }
}
