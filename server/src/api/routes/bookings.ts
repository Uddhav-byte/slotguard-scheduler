import { Router } from 'express';
import type { SqliteDb } from '../../db/connection.js';
import {
  cancelBookingAtomic,
  createBookingAtomic,
  getBookingById,
  getBookingEvents,
  listBookings,
  rescheduleBookingAtomic,
  transitionBookingStatus,
} from '../../domain/booking-service.js';
import {
  cancelBookingSchema,
  createBookingSchema,
  rescheduleBookingSchema,
} from '../../domain/validation.js';
import type { RequestWithUser } from '../middleware.js';

export function createBookingsRouter(db: SqliteDb): Router {
  const router = Router();

  router.get('/bookings', (req: RequestWithUser, res) => {
    const mine = req.query.mine === 'true';
    const userId = mine ? req.currentUser?.id : (req.query.userId as string | undefined);
    const resourceId = req.query.resourceId as string | undefined;
    const status = req.query.status as string | undefined;
    const bookings = listBookings(db, { userId, resourceId, status });
    res.json({ bookings });
  });

  router.get('/bookings/:id', (req, res) => {
    const booking = getBookingById(db, req.params.id);
    const events = getBookingEvents(db, req.params.id);
    res.json({ booking, events });
  });

  router.post('/bookings', (req: RequestWithUser, res) => {
    const parsed = createBookingSchema.parse(req.body);
    const headerKey = req.header('idempotency-key');
    const result = createBookingAtomic(db, {
      ...parsed,
      userId: req.currentUser!.id,
      idempotencyKey: parsed.idempotencyKey ?? headerKey ?? undefined,
    });
    res.status(result.replayed ? 200 : 201).json(result);
  });

  router.post('/bookings/:id/cancel', (req: RequestWithUser, res) => {
    const parsed = cancelBookingSchema.parse(req.body ?? {});
    const result = cancelBookingAtomic(db, {
      bookingId: String(req.params.id),
      actor: req.currentUser!,
      reason: parsed.reason,
      adminOverride: parsed.adminOverride,
    });
    res.json(result);
  });

  router.post('/bookings/:id/reschedule', (req: RequestWithUser, res) => {
    const parsed = rescheduleBookingSchema.parse(req.body);
    const booking = rescheduleBookingAtomic(db, {
      bookingId: String(req.params.id),
      actor: req.currentUser!,
      newStartTime: parsed.startTime,
      newEndTime: parsed.endTime,
      reason: parsed.reason,
    });
    res.json({ booking });
  });

  router.post('/bookings/:id/check-in', (req: RequestWithUser, res) => {
    const booking = transitionBookingStatus(db, {
      bookingId: String(req.params.id),
      actor: req.currentUser!,
      target: 'checked_in',
    });
    res.json({ booking });
  });

  router.post('/bookings/:id/complete', (req: RequestWithUser, res) => {
    const booking = transitionBookingStatus(db, {
      bookingId: String(req.params.id),
      actor: req.currentUser!,
      target: 'completed',
    });
    res.json({ booking });
  });

  router.post('/bookings/:id/no-show', (req: RequestWithUser, res) => {
    const booking = transitionBookingStatus(db, {
      bookingId: String(req.params.id),
      actor: req.currentUser!,
      target: 'no_show',
    });
    res.json({ booking });
  });

  return router;
}
