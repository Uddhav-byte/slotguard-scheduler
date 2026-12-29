import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

export const config = {
  port: Number(process.env.PORT ?? 3001),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  databasePath: path.resolve(process.cwd(), process.env.DATABASE_PATH ?? './data/slotguard.sqlite'),
  workerPollMs: Number(process.env.WORKER_POLL_MS ?? 2500),
  workerConcurrency: Number(process.env.WORKER_CONCURRENCY ?? 4),
  jobMaxAttempts: Number(process.env.JOB_MAX_ATTEMPTS ?? 4),
  jobLockTimeoutMs: Number(process.env.JOB_LOCK_TIMEOUT_MS ?? 30_000),
  reminderLeadMinutesLong: Number(process.env.REMINDER_LEAD_MINUTES_LONG ?? 1440),
  reminderLeadMinutesShort: Number(process.env.REMINDER_LEAD_MINUTES_SHORT ?? 60),
  emailTransport: (process.env.EMAIL_TRANSPORT ?? 'outbox') as 'outbox',
  emailFrom: process.env.EMAIL_FROM ?? 'noreply@slotguard.local',
  emailFailRate: Number(process.env.EMAIL_FAIL_RATE ?? 0),
};
