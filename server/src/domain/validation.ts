import { z } from 'zod';

export const createBookingSchema = z.object({
  resourceId: z.string().min(1),
  title: z.string().trim().min(2).max(120),
  notes: z.string().trim().max(500).optional().default(''),
  startTime: z.string().datetime({ offset: true }),
  endTime: z.string().datetime({ offset: true }),
  idempotencyKey: z.string().trim().min(4).max(120).optional(),
});

export const cancelBookingSchema = z.object({
  reason: z.string().trim().min(2).max(300).optional().default('Cancelled by user'),
  adminOverride: z.boolean().optional().default(false),
});

export const rescheduleBookingSchema = z.object({
  startTime: z.string().datetime({ offset: true }),
  endTime: z.string().datetime({ offset: true }),
  reason: z.string().trim().max(300).optional().default('Rescheduled by user'),
});

export const waitlistCreateSchema = z.object({
  resourceId: z.string().min(1),
  startTime: z.string().datetime({ offset: true }),
  endTime: z.string().datetime({ offset: true }),
});

export const createResourceSchema = z.object({
  name: z.string().trim().min(3).max(80),
  category: z.enum(['clinic', 'court', 'study_room']),
  location: z.string().trim().min(2).max(100),
  description: z.string().trim().min(5).max(400),
  capacity: z.number().int().min(1).max(100),
  slotDurationMinutes: z.number().int().min(15).max(240),
  bufferMinutes: z.number().int().min(0).max(60).default(0),
  openHour: z.number().int().min(0).max(22),
  closeHour: z.number().int().min(1).max(24),
  priceCents: z.number().int().min(0).max(500_000),
  amenities: z.array(z.string().trim().min(1)).max(12).default([]),
  policyId: z.string().min(1),
});

export const updateResourceSchema = z.object({
  active: z.boolean().optional(),
  bufferMinutes: z.number().int().min(0).max(60).optional(),
  priceCents: z.number().int().min(0).max(500_000).optional(),
  policyId: z.string().min(1).optional(),
});

export const raceTestSchema = z.object({
  resourceId: z.string().min(1),
  startTime: z.string().datetime({ offset: true }),
  endTime: z.string().datetime({ offset: true }),
  concurrency: z.number().int().min(2).max(40).default(12),
});
