# GALAXY INN POS — Repository / Supabase Connection

This repository is `grimr3896/sporty` and targets the existing Supabase project **GALAXY INN V2**.

- Project reference: `wjrrcvljhkciuzgmdxck`
- Project URL: `https://wjrrcvljhkciuzgmdxck.supabase.co`
- PostgreSQL host: `db.wjrrcvljhkciuzgmdxck.supabase.co`
- Region: `eu-west-1`
- Database engine: PostgreSQL 17

## Application database architecture

The app uses **Express + node-postgres (`pg`)** to connect directly to Supabase PostgreSQL. The browser must never connect to PostgreSQL and must never receive the database password.

Set the server-side `DATABASE_URL` secret to the PostgreSQL **Transaction pooler** URI copied from:

Supabase Dashboard → GALAXY INN V2 → Connect → Transaction pooler.

Use the exact URI supplied by Supabase; replace its password placeholder with the project's database password. Do not commit the completed URI to GitHub. For local development, put it in an ignored `.env` file. For Vercel or other hosting, add it as a server-side environment variable in the API deployment settings.

Required environment:

- `DATABASE_URL` — Supabase PostgreSQL transaction-pooler URI (secret).
- `SUPABASE_PROJECT_REF=wjrrcvljhkciuzgmdxck`
- `SUPABASE_PROJECT_URL=https://wjrrcvljhkciuzgmdxck.supabase.co`
- `PG_POOL_MAX=3` for serverless hosting.
- `PG_SSL_REJECT_UNAUTHORIZED=true`
- `CORS_ORIGINS` and `APP_URL` for the deployed frontend origin(s).

See `.env.example`. Never prefix database secrets with `VITE_`.

## Connection verification

Start the API and call:

```http
GET /api/health
```

A successful response must report `status: "ok"`, `database: "connected"`, and the expected project reference. A 503 with `DATABASE_UNCONFIGURED` means the hosting environment has not received `DATABASE_URL`. A database connection error means the URI, password, network, or SSL configuration needs correction.

## Existing database compatibility — important

The Supabase project is already active and contains an existing GALAXY INN schema and business tables. It also has a recorded migration named `galaxy_inn_v2_core_schema`.

The current repository's original SQL migration set was written for an earlier hospitality schema (including waiter tabs and bottle/shot inventory). **Do not blindly run those old migrations against the live project.** First reconcile the repository migrations and application queries against the live database schema, preserve existing business data, and introduce only reviewed additive migrations. Never drop or overwrite existing tables to make the repository appear connected.

The database has previously been observed with RLS disabled on multiple public tables. Do not expose a Supabase anon/publishable key as a substitute for the Express database connection. Before enabling RLS, design and test policies that match this app's server-side access model; enabling RLS without policies would block normal access for client roles. Keep privileged database credentials exclusively on the server.

## Migrations and tests

After schema reconciliation and a backup:

```bash
npm run db:migrate
npm test
```

Do not apply the legacy migrations as-is until their compatibility is verified. Never run destructive tests against production data.

## Deployment

The frontend can be hosted on Vercel. The Express API must run in an environment compatible with the repository's serverless adapter or as a persistent Node.js service. Add `DATABASE_URL` only to the API's server-side environment variables. Verify `GET /api/health` after deployment before treating the integration as live.
