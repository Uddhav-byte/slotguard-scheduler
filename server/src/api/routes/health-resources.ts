import { Router } from 'express';
import type { ResourceCategory } from '../../../../shared/types.js';
import type { SqliteDb } from '../../db/connection.js';
import { listPolicies } from '../../domain/policy-repo.js';
import {
  createResource,
  getResourceById,
  listResources,
  updateResource,
} from '../../domain/resource-service.js';
import { createResourceSchema, updateResourceSchema } from '../../domain/validation.js';
import { requireAdmin } from '../middleware.js';

export function createHealthResourcesRouter(db: SqliteDb): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    const dbCheck = db.prepare('SELECT 1 AS ok').get() as { ok: number };
    const bookingsCount = (
      db.prepare('SELECT COUNT(*) AS count FROM bookings').get() as { count: number }
    ).count;
    res.json({
      status: dbCheck.ok === 1 ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      bookingsCount,
    });
  });

  router.get('/policies', (_req, res) => {
    res.json({ policies: listPolicies(db) });
  });

  router.get('/resources', (req, res) => {
    const category = req.query.category as ResourceCategory | undefined;
    const includeInactive = req.query.includeInactive === 'true';
    const resources = listResources(db, {
      ...(category ? { category } : {}),
      includeInactive,
    });
    res.json({ resources });
  });

  router.get('/resources/:id', (req, res) => {
    res.json({ resource: getResourceById(db, req.params.id) });
  });

  router.post('/resources', requireAdmin, (req, res) => {
    const input = createResourceSchema.parse(req.body);
    const resource = createResource(db, input);
    res.status(201).json({ resource });
  });

  router.patch('/resources/:id', requireAdmin, (req, res) => {
    const patch = updateResourceSchema.parse(req.body);
    const resource = updateResource(db, String(req.params.id), patch);
    res.json({ resource });
  });

  return router;
}
