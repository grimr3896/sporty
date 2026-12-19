# GALAXY INN POS — Supabase PostgreSQL Migrations

Target Supabase Project Reference: `wjrrcvljhkciuzgmdxck`

## Applying Migrations

Set your server-side `DATABASE_URL` environment variable (never commit it, never expose it with `VITE_`), then run:

```bash
npm run db:migrate
npm run db:seed
```

Or run each SQL file in order via the Supabase SQL Editor or `psql`:

1. `migrations/001_auth_and_users.sql`
2. `migrations/002_business_settings.sql`
3. `migrations/003_inventory.sql`
4. `migrations/004_sales_and_payments.sql`
5. `migrations/005_waiters_and_tabs.sql`
6. `migrations/006_shifts_expenses_audit.sql`
7. `seed/001_initial_config.sql`

## Backup & Rollback

- **Before migrating production**: take a logical backup:
  ```bash
  pg_dump "$DATABASE_URL" --format=custom --file=galaxy_inn_backup_$(date +%Y%m%d_%H%M%S).dump
  ```
- **Restore**:
  ```bash
  pg_restore --clean --if-exists --dbname="$DATABASE_URL" galaxy_inn_backup_YYYYMMDD_HHMMSS.dump
  ```
- Every migration is wrapped in a transaction by `server/scripts/migrate.ts` and tracked in `schema_migrations`.
