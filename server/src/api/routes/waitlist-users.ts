import { Router } from 'express';
import type { User } from '../../../../shared/types.js';
import type { SqliteDb } from '../../db/connection.js';
import { waitlistCreateSchema } from '../../domain/validation.js';
import { joinWaitlist, listWaitlistEntries } from '../../domain/waitlist-service.js';
import type { RequestWithUser } from '../middleware.js';

export function createWaitlistUsersRouter(db: SqliteDb): Router {
  const router = Router();

  router.get('/users', (_req, res) => {
    const rows = db
      .prepare('SELECT id, name, email, role, created_at FROM users ORDER BY role DESC, name ASC')
      .all() as Array<{
      id: string;
      name: string;
      email: string;
      role: User['role'];
      created_at: string;
    }>;

    res.json({
      users: rows.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        createdAt: u.created_at,
      })),
    });
  });

  router.get('/waitlist', (req: RequestWithUser, res) => {
    const mine = req.query.mine === 'true';
    const entries = listWaitlistEntries(db, mine ? req.currentUser?.id : undefined);
    res.json({ entries });
  });

  router.post('/waitlist', (req: RequestWithUser, res) => {
    const parsed = waitlistCreateSchema.parse(req.body);
    const entry = joinWaitlist(db, {
      ...parsed,
      userId: req.currentUser!.id,
    });
    res.status(201).json({ entry });
  });

  return router;
}
