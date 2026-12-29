import crypto from 'node:crypto';
import type { Resource, ResourceCategory } from '../../../shared/types.js';
import type { SqliteDb } from '../db/connection.js';
import { NotFoundError, PolicyViolationError } from './errors.js';
import { getPolicyById } from './policy-repo.js';

interface JoinedResourceRow {
  id: string;
  slug: string;
  name: string;
  category: ResourceCategory;
  location: string;
  description: string;
  capacity: number;
  slot_duration_minutes: number;
  buffer_minutes: number;
  open_hour: number;
  close_hour: number;
  price_cents: number;
  amenities_json: string;
  active: number;
  policy_id: string;
  policy_name: string;
  policy_description: string;
  free_cancel_hours: number;
  late_cancel_hours: number;
  min_cancel_hours: number;
  late_fee_percent: number;
  no_show_fee_percent: number;
}

const SELECT_RESOURCES = `
  SELECT r.*,
         p.name AS policy_name,
         p.description AS policy_description,
         p.free_cancel_hours,
         p.late_cancel_hours,
         p.min_cancel_hours,
         p.late_fee_percent,
         p.no_show_fee_percent
  FROM resources r
  JOIN cancellation_policies p ON p.id = r.policy_id
`;

function mapResource(row: JoinedResourceRow): Resource {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    category: row.category,
    location: row.location,
    description: row.description,
    capacity: row.capacity,
    slotDurationMinutes: row.slot_duration_minutes,
    bufferMinutes: row.buffer_minutes,
    openHour: row.open_hour,
    closeHour: row.close_hour,
    priceCents: row.price_cents,
    amenities: JSON.parse(row.amenities_json) as string[],
    active: Boolean(row.active),
    policyId: row.policy_id,
    policy: {
      id: row.policy_id,
      name: row.policy_name,
      description: row.policy_description,
      freeCancelHours: row.free_cancel_hours,
      lateCancelHours: row.late_cancel_hours,
      minCancelHours: row.min_cancel_hours,
      lateFeePercent: row.late_fee_percent,
      noShowFeePercent: row.no_show_fee_percent,
    },
  };
}

export function listResources(
  db: SqliteDb,
  filter: { category?: ResourceCategory; includeInactive?: boolean } = {},
): Resource[] {
  const clauses: string[] = [];
  const args: string[] = [];
  if (filter.category) {
    clauses.push('r.category = ?');
    args.push(filter.category);
  }
  if (!filter.includeInactive) {
    clauses.push('r.active = 1');
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(`${SELECT_RESOURCES} ${where} ORDER BY r.category ASC, r.name ASC`)
    .all(...args) as unknown as JoinedResourceRow[];
  return rows.map(mapResource);
}

export function getResourceById(db: SqliteDb, id: string): Resource {
  const row = db
    .prepare(`${SELECT_RESOURCES} WHERE r.id = ?`)
    .get(id) as JoinedResourceRow | undefined;
  if (!row) {
    throw new NotFoundError(`Resource "${id}" not found.`);
  }
  return mapResource(row);
}

export function createResource(
  db: SqliteDb,
  input: {
    name: string;
    category: ResourceCategory;
    location: string;
    description: string;
    capacity: number;
    slotDurationMinutes: number;
    bufferMinutes: number;
    openHour: number;
    closeHour: number;
    priceCents: number;
    amenities: string[];
    policyId: string;
  },
): Resource {
  if (input.closeHour <= input.openHour) {
    throw new PolicyViolationError('INVALID_HOURS', 'closeHour must be greater than openHour.');
  }
  getPolicyById(db, input.policyId);

  const id = `res_${crypto.randomUUID().slice(0, 8)}`;
  const slugBase = input.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  const slug = `${slugBase}-${id.slice(-4)}`;

  db.prepare(
    `INSERT INTO resources (
      id, slug, name, category, location, description, capacity,
      slot_duration_minutes, buffer_minutes, open_hour, close_hour,
      price_cents, amenities_json, active, policy_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
  ).run(
    id,
    slug,
    input.name,
    input.category,
    input.location,
    input.description,
    input.capacity,
    input.slotDurationMinutes,
    input.bufferMinutes,
    input.openHour,
    input.closeHour,
    input.priceCents,
    JSON.stringify(input.amenities),
    input.policyId,
    new Date().toISOString(),
  );

  return getResourceById(db, id);
}

export function updateResource(
  db: SqliteDb,
  id: string,
  patch: { active?: boolean; bufferMinutes?: number; priceCents?: number; policyId?: string },
): Resource {
  getResourceById(db, id);
  if (patch.policyId) getPolicyById(db, patch.policyId);

  const updates: string[] = [];
  const args: Array<string | number> = [];

  if (patch.active !== undefined) {
    updates.push('active = ?');
    args.push(patch.active ? 1 : 0);
  }
  if (patch.bufferMinutes !== undefined) {
    updates.push('buffer_minutes = ?');
    args.push(patch.bufferMinutes);
  }
  if (patch.priceCents !== undefined) {
    updates.push('price_cents = ?');
    args.push(patch.priceCents);
  }
  if (patch.policyId !== undefined) {
    updates.push('policy_id = ?');
    args.push(patch.policyId);
  }

  if (updates.length > 0) {
    args.push(id);
    db.prepare(`UPDATE resources SET ${updates.join(', ')} WHERE id = ?`).run(...args);
  }

  return getResourceById(db, id);
}
