import type { CancellationPolicy } from '../../../shared/types.js';
import type { SqliteDb } from '../db/connection.js';
import { NotFoundError } from './errors.js';

interface PolicyRow {
  id: string;
  name: string;
  description: string;
  free_cancel_hours: number;
  late_cancel_hours: number;
  min_cancel_hours: number;
  late_fee_percent: number;
  no_show_fee_percent: number;
}

export function mapPolicyRow(row: PolicyRow): CancellationPolicy {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    freeCancelHours: row.free_cancel_hours,
    lateCancelHours: row.late_cancel_hours,
    minCancelHours: row.min_cancel_hours,
    lateFeePercent: row.late_fee_percent,
    noShowFeePercent: row.no_show_fee_percent,
  };
}

export function listPolicies(db: SqliteDb): CancellationPolicy[] {
  const rows = db
    .prepare('SELECT * FROM cancellation_policies ORDER BY free_cancel_hours DESC')
    .all() as unknown as PolicyRow[];
  return rows.map(mapPolicyRow);
}

export function getPolicyById(db: SqliteDb, policyId: string): CancellationPolicy {
  const row = db
    .prepare('SELECT * FROM cancellation_policies WHERE id = ?')
    .get(policyId) as PolicyRow | undefined;
  if (!row) {
    throw new NotFoundError(`Cancellation policy "${policyId}" not found.`);
  }
  return mapPolicyRow(row);
}
