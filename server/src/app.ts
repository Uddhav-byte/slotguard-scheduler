import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import type { SqliteDb } from './db/connection.js';
import { createOutboxTransport, type EmailTransport } from './queue/transport.js';
import { BackgroundQueueWorker } from './queue/worker.js';
import { attachUserContext, errorHandler } from './api/middleware.js';
import { createAdminRouter } from './api/routes/admin.js';
import { createAvailabilityRouter } from './api/routes/availability.js';
import { createBookingsRouter } from './api/routes/bookings.js';
import { createConcurrencyLabRouter } from './api/routes/concurrency-lab.js';
import { createHealthResourcesRouter } from './api/routes/health-resources.js';
import { createWaitlistUsersRouter } from './api/routes/waitlist-users.js';

export interface AppBundle {
  app: express.Express;
  worker: BackgroundQueueWorker;
  transport: EmailTransport;
}

export function createApp(
  db: SqliteDb,
  options: {
    workerPollMs?: number;
    workerConcurrency?: number;
    lockTimeoutMs?: number;
    emailFailRate?: number;
  } = {},
): AppBundle {
  const app = express();
  const transport = createOutboxTransport(db, options.emailFailRate ?? 0);
  const worker = new BackgroundQueueWorker(db, transport, {
    pollMs: options.workerPollMs ?? 2500,
    concurrency: options.workerConcurrency ?? 4,
    lockTimeoutMs: options.lockTimeoutMs ?? 30_000,
  });

  app.use(cors());
  app.use(express.json());
  app.use('/api', attachUserContext(db));

  app.use('/api', createHealthResourcesRouter(db));
  app.use('/api', createAvailabilityRouter(db));
  app.use('/api', createBookingsRouter(db));
  app.use('/api', createConcurrencyLabRouter(db));
  app.use('/api', createWaitlistUsersRouter(db));
  app.use('/api', createAdminRouter(db, worker, transport));

  const clientDist = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.use(errorHandler);

  return { app, worker, transport };
}
