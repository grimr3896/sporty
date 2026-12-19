import type pg from 'pg';
import { query } from '../config/database.ts';

export interface AuditEntryInput {
  userId?: string | null;
  userEmail?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  ipAddress?: string | null;
  metadata?: Record<string, unknown>;
}

export async function recordAuditLog(
  input: AuditEntryInput,
  client?: pg.PoolClient,
): Promise<void> {
  const sql = `
    INSERT INTO audit_logs (user_id, user_email, action, entity_type, entity_id, ip_address, metadata)
    VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
  `;
  const params = [
    input.userId ?? null,
    input.userEmail ?? null,
    input.action,
    input.entityType,
    input.entityId ?? null,
    input.ipAddress ?? null,
    JSON.stringify(input.metadata ?? {}),
  ];
  try {
    if (client) {
      await client.query(sql, params);
    } else {
      await query(sql, params);
    }
  } catch (err) {
    console.error('[audit] Failed to write audit log:', err instanceof Error ? err.message : err);
  }
}
