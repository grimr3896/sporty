import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { getPool, closePool } from '../config/database.ts';

dotenv.config();

async function runSeed() {
  const pool = getPool();
  const seedFile = path.resolve(process.cwd(), 'supabase', 'seed', '001_initial_config.sql');
  if (!fs.existsSync(seedFile)) {
    throw new Error(`Seed file not found: ${seedFile}`);
  }
  const sql = fs.readFileSync(seedFile, 'utf-8');
  const client = await pool.connect();
  try {
    console.log('[seed] Applying safe initial configuration seed...');
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('COMMIT');
    console.log('[seed] Seed complete.');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await closePool();
  }
}

runSeed().catch((err) => {
  console.error('[seed] Failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
