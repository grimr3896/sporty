import { Router } from 'express';
import { isDatabaseConfigured, query } from '../config/database.ts';
import { SUPABASE_PROJECT_REF } from '../../shared/constants/index.ts';
import type { HealthStatus } from '../../shared/types/index.ts';

const router = Router();

router.get('/', async (_req, res) => {
  const timestamp = new Date().toISOString();

  if (!isDatabaseConfigured()) {
    const payload: HealthStatus = {
      status: 'unconfigured',
      api: 'ok',
      database: 'unconfigured',
      databaseLatencyMs: null,
      migrationsApplied: null,
      hasUsers: null,
      projectRef: process.env.SUPABASE_PROJECT_REF || SUPABASE_PROJECT_REF,
      timestamp,
      message: 'DATABASE_URL is not configured on the server. Add your Supabase PostgreSQL connection string in environment secrets.',
    };
    return res.status(503).json({ ok: true, data: payload });
  }

  const start = Date.now();
  try {
    await query('SELECT 1 AS ok');
    const databaseLatencyMs = Date.now() - start;

    let migrationsApplied: number | null = null;
    let hasUsers: boolean | null = null;
    try {
      const mRes = await query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM schema_migrations');
      migrationsApplied = Number(mRes.rows[0]?.cnt ?? 0);
    } catch {
      migrationsApplied = 0;
    }
    try {
      const uRes = await query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM users');
      hasUsers = Number(uRes.rows[0]?.cnt ?? 0) > 0;
    } catch {
      hasUsers = false;
    }

    const payload: HealthStatus = {
      status: 'ok',
      api: 'ok',
      database: 'connected',
      databaseLatencyMs,
      migrationsApplied,
      hasUsers,
      projectRef: process.env.SUPABASE_PROJECT_REF || SUPABASE_PROJECT_REF,
      timestamp,
    };
    return res.status(200).json({ ok: true, data: payload });
  } catch (err) {
    console.error('[health] Database ping failed:', err instanceof Error ? err.message : err);
    const payload: HealthStatus = {
      status: 'degraded',
      api: 'ok',
      database: 'disconnected',
      databaseLatencyMs: Date.now() - start,
      migrationsApplied: null,
      hasUsers: null,
      projectRef: process.env.SUPABASE_PROJECT_REF || SUPABASE_PROJECT_REF,
      timestamp,
      message: 'Unable to connect to PostgreSQL database. Verify DATABASE_URL and network/SSL settings.',
    };
    return res.status(503).json({ ok: true, data: payload });
  }
});

export default router;
