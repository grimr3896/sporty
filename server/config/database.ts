import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config();

const { Pool } = pg;

let poolInstance: pg.Pool | null = null;

export class DatabaseUnconfiguredError extends Error {
  statusCode = 503;
  code = 'DATABASE_UNCONFIGURED';
  constructor() {
    super('PostgreSQL database is not configured. Set DATABASE_URL to connect to Supabase project wjrrcvljhkciuzgmdxck.');
    this.name = 'DatabaseUnconfiguredError';
  }
}

export function isDatabaseConfigured(): boolean {
  const url = process.env.DATABASE_URL?.trim();
  return Boolean(url && (url.startsWith('postgres://') || url.startsWith('postgresql://')));
}

export function getPool(): pg.Pool {
  if (!isDatabaseConfigured()) {
    throw new DatabaseUnconfiguredError();
  }
  if (!poolInstance) {
    const connectionString = process.env.DATABASE_URL!.trim();
    const isLocal = connectionString.includes('localhost') || connectionString.includes('127.0.0.1');
    const rejectUnauthorized = process.env.PG_SSL_REJECT_UNAUTHORIZED !== 'false';
    const max = Math.min(25, Math.max(2, Number(process.env.PG_POOL_MAX ?? 10) || 10));

    poolInstance = new Pool({
      connectionString,
      max,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      ssl: isLocal ? false : { rejectUnauthorized },
    });

    poolInstance.on('error', (err) => {
      console.error('[db] Unexpected idle client error:', err.message);
    });
  }
  return poolInstance;
}

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params?: unknown[],
): Promise<pg.QueryResult<T>> {
  const pool = getPool();
  return pool.query<T>(text, params);
}

export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      console.error('[db] Rollback error:', rollbackErr instanceof Error ? rollbackErr.message : rollbackErr);
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function closePool(): Promise<void> {
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
  }
}
