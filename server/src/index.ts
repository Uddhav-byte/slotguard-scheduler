import { createApp } from './app.js';
import { config } from './config.js';
import { closeDatabase, getDatabase } from './db/connection.js';
import { runMigrations } from './db/migrate.js';
import { seedDatabase } from './db/seed.js';

const db = getDatabase(config.databasePath);
const applied = runMigrations(db);
seedDatabase(db);

if (applied.length > 0) {
  console.log(`[SlotGuard DB] Applied migrations: ${applied.join(', ')}`);
}

const { app, worker } = createApp(db, {
  workerPollMs: config.workerPollMs,
  workerConcurrency: config.workerConcurrency,
  lockTimeoutMs: config.jobLockTimeoutMs,
  emailFailRate: config.emailFailRate,
});

worker.start();

const server = app.listen(config.port, () => {
  console.log(`[SlotGuard API] Listening on http://localhost:${config.port}`);
  console.log(`[SlotGuard Queue] Worker polling every ${config.workerPollMs}ms`);
});

function shutdown(signal: string) {
  console.log(`\n[SlotGuard] Received ${signal}, shutting down gracefully...`);
  worker.stop();
  server.close(() => {
    closeDatabase();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
