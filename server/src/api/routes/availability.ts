import { Router } from 'express';
import { formatLocalDateKey } from '../../../../shared/time.js';
import type { SqliteDb } from '../../db/connection.js';
import { getResourceAvailabilityForDate } from '../../domain/availability.js';
import { listResources } from '../../domain/resource-service.js';

export function createAvailabilityRouter(db: SqliteDb): Router {
  const router = Router();

  router.get('/resources/:id/availability', (req, res) => {
    const dateKey = String(req.query.date ?? formatLocalDateKey());
    const slots = getResourceAvailabilityForDate(db, req.params.id, dateKey);
    res.json({ resourceId: req.params.id, date: dateKey, slots });
  });

  router.get('/availability/matrix', (req, res) => {
    const dateKey = String(req.query.date ?? formatLocalDateKey());
    const resources = listResources(db);
    const matrix = resources.map((resource) => ({
      resourceId: resource.id,
      resourceName: resource.name,
      category: resource.category,
      slots: getResourceAvailabilityForDate(db, resource.id, dateKey),
    }));
    res.json({ date: dateKey, matrix });
  });

  return router;
}
