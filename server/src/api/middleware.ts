import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import type { User } from '../../../shared/types.js';
import type { SqliteDb } from '../db/connection.js';
import { AppError, ForbiddenError } from '../domain/errors.js';

export interface RequestWithUser extends Request {
  currentUser?: User;
}

export function attachUserContext(db: SqliteDb) {
  return (req: RequestWithUser, _res: Response, next: NextFunction) => {
    const requestedId = String(req.header('x-user-id') ?? 'usr_maya');
    const row = db
      .prepare('SELECT id, name, email, role, created_at FROM users WHERE id = ?')
      .get(requestedId) as
      | { id: string; name: string; email: string; role: User['role']; created_at: string }
      | undefined;

    const fallback = row
      ? row
      : (db
          .prepare('SELECT id, name, email, role, created_at FROM users ORDER BY role DESC LIMIT 1')
          .get() as
          | { id: string; name: string; email: string; role: User['role']; created_at: string }
          | undefined);

    if (fallback) {
      req.currentUser = {
        id: fallback.id,
        name: fallback.name,
        email: fallback.email,
        role: fallback.role,
        createdAt: fallback.created_at,
      };
    }
    next();
  };
}

export function requireAdmin(req: RequestWithUser, _res: Response, next: NextFunction) {
  if (!req.currentUser || req.currentUser.role !== 'admin') {
    next(new ForbiddenError('Admin role required for this action. Switch to Alex Rivera (Admin).'));
    return;
  }
  next();
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
        issues: err.issues,
      },
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }

  console.error('[SlotGuard API Error]', err);
  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: err instanceof Error ? err.message : 'Unexpected server error',
    },
  });
}
