import { Router } from 'express';
import type { SqliteDb } from '../../db/connection.js';
import { runConcurrencyRaceTest } from '../../domain/concurrency-lab.js';
import { raceTestSchema } from '../../domain/validation.js';
import type { RequestWithUser } from '../middleware.js';

export function createConcurrencyLabRouter(db: SqliteDb): Router {
  const router = Router();

  router.post('/lab/race-test', async (req: RequestWithUser, res) => {
    const parsed = raceTestSchema.parse(req.body);
    const result = await runConcurrencyRaceTest(db, {
      resourceId: parsed.resourceId,
      userId: req.currentUser!.id,
      startTime: parsed.startTime,
      endTime: parsed.endTime,
      concurrency: parsed.concurrency,
    });
    res.json(result);
  });

  return router;
}
