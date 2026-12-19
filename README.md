# GALAXY INN — Production POS System

Complete hospitality Point of Sale system built with **React + TypeScript + Vite + Tailwind CSS + shadcn/ui + Express + PostgreSQL (`pg`)**.

Target Supabase PostgreSQL Project Reference: `wjrrcvljhkciuzgmdxck`

## Key Modules

- **Authentication & RBAC**: `SUPER_ADMIN`, `ADMIN_1`, `ADMIN_2`, `CASHIER` roles, scrypt password hashing, SHA-256 hashed server-side sessions (`HttpOnly; Secure; SameSite=None; Partitioned` cookie + memory-only Bearer fallback), CSRF protection, login throttling, and immutable audit logs.
- **First-Run Administrator Setup**: When PostgreSQL is initialized with no `SUPER_ADMIN`, the sign-in screen exposes a one-time atomic setup form (`/api/auth/claim-admin`, guarded by a PostgreSQL advisory lock) that permanently locks itself once claimed.
- **Inventory & Bottle/Shot Conversion**: Supports whole bottles and individual shots from the same physical stock with configurable bottle volume (ml), shot volume (ml), wastage allowance (%), and automatic cost-per-shot and stock-fraction deduction.
- **POS Register**: Barcode/SKU/name search, category filter, unit switching (bottle/unit vs shot), line/order discounts, split payments (`cash`, `mpesa`, `card`), idempotency keys to prevent duplicate sales, waiter tab assignment, and printable receipts.
- **Waiter Accountability**: Waiters do not receive POS login accounts. Cashiers assign drinks to waiter tabs and record partial or full settlements with complete statements.
- **Cashier Shifts & Reconciliations**: Opening float, cash/M-Pesa/card tracking, drawer withdrawals/expenses, expected vs actual cash variance, and manager approval.
- **Expenses & Financial Reporting**: Expenses linked to shift cash and duplicate-safe `financial_records`, plus daily/product/category/staff/valuation/P&L reports with CSV & PDF exports.

## Environment Variables

Configure these strictly on the server (never prefix secrets with `VITE_`):

- `DATABASE_URL` — Supabase PostgreSQL connection string (`postgres://...`)
- `SUPABASE_PROJECT_REF` — `wjrrcvljhkciuzgmdxck`
- `PG_POOL_MAX` — Pool size (default `10`)
- `PG_SSL_REJECT_UNAUTHORIZED` — `true` (default)
- `CORS_ORIGINS` — Optional comma-separated allowed frontend origins
- `ADMIN_BOOTSTRAP_PASSWORD` — Optional secret enforcing the first-run Super Admin password

## Database Setup, Migrations & Backup

```bash
npm run db:migrate
npm run db:seed
```

Logical backup and restore:

```bash
pg_dump "$DATABASE_URL" --format=custom --file=galaxy_inn_backup.dump
pg_restore --clean --if-exists --dbname="$DATABASE_URL" galaxy_inn_backup.dump
```

## Deployment (Vercel + Supabase PostgreSQL)

1. Connect the repository to Vercel.
2. Add the environment variables above in Vercel Project Settings (Production & Preview).
3. `vercel.json` builds the Vite frontend into `dist/` and routes all `/api/*` requests through the Express serverless adapter at `api/index.ts`.
4. Verify live availability via `GET /api/health`.

## Automated Tests

```bash
npm test
```

## Profit Calculation Methodology

- **Revenue**: Sum of non-voided, non-refunded sales totals.
- **Gross Profit**: `Revenue - COGS`, where COGS uses purchase cost snapshots captured at sale time (adjusted for wastage-inclusive shot conversion).
- **Net Profit**: `Gross Profit - Operating Expenses`.
