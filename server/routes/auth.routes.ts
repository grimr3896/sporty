import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { query, withTransaction, isDatabaseConfigured } from '../config/database.ts';
import { loginSchema, claimAdminSchema } from '../../shared/schemas/index.ts';
import { hashPassword, verifyPassword, generateSessionToken, hashToken, timingSafeEqualString } from '../utils/crypto.ts';
import { AppError, asyncHandler, sendOk, getClientIp } from '../utils/errors.ts';
import { recordAuditLog } from '../services/audit.service.ts';
import {
  requireAuth,
  extractSessionToken,
  setSessionCookie,
  clearSessionCookie,
  SESSION_TTL_HOURS,
  previewTempStore,
  ALL_PERMISSIONS,
} from '../middleware/auth.ts';
import type { AuthUser, SetupStatus } from '../../shared/types/index.ts';
import type { RoleCode } from '../../shared/constants/index.ts';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    ok: false,
    error: { code: 'RATE_LIMITED', message: 'Too many authentication attempts. Please try again shortly.' },
  },
});

async function createSessionForUser(userId: string, ip: string, userAgent: string) {
  const token = generateSessionToken();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 60 * 60 * 1000);
  await query(
    `INSERT INTO user_sessions (user_id, token_hash, ip_address, user_agent, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [userId, tokenHash, ip, userAgent, expiresAt.toISOString()],
  );
  return { token, expiresAt };
}

function createPreviewSession(user: AuthUser) {
  const token = generateSessionToken();
  const tokenHash = hashToken(token);
  const expiresAt = Date.now() + SESSION_TTL_HOURS * 60 * 60 * 1000;
  previewTempStore.sessions.set(tokenHash, { user, expiresAt });
  return { token, expiresAt };
}

function buildPreviewUser(email: string, username: string, fullName: string): AuthUser {
  return {
    id: 'temp-preview-admin',
    email,
    username,
    fullName,
    phone: null,
    role: 'SUPER_ADMIN',
    roleName: 'Temporary Administrator',
    permissions: ALL_PERMISSIONS,
    isActive: true,
    lastLoginAt: new Date().toISOString(),
  };
}

async function loadAuthUser(userId: string): Promise<AuthUser> {
  const userRes = await query<{
    id: string;
    email: string;
    username: string;
    full_name: string;
    phone: string | null;
    is_active: boolean;
    last_login_at: string | null;
    role_id: string;
    role_code: RoleCode;
    role_name: string;
  }>(
    `SELECT u.id, u.email, u.username, u.full_name, u.phone, u.is_active, u.last_login_at,
            r.id AS role_id, r.code AS role_code, r.name AS role_name
     FROM users u
     JOIN roles r ON r.id = u.role_id
     WHERE u.id = $1`,
    [userId],
  );
  const u = userRes.rows[0];
  if (!u) throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');
  const permsRes = await query<{ code: string }>(
    `SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = $1 ORDER BY p.code`,
    [u.role_id],
  );
  return {
    id: u.id,
    email: u.email,
    username: u.username,
    fullName: u.full_name,
    phone: u.phone,
    role: u.role_code,
    roleName: u.role_name,
    permissions: permsRes.rows.map((p) => p.code),
    isActive: u.is_active,
    lastLoginAt: u.last_login_at,
  };
}

router.get('/setup-status', asyncHandler(async (_req, res) => {
  const envTempConfigured = Boolean(process.env.TEMP_ADMIN_PASSWORD?.trim());
  const envBootstrapConfigured = Boolean(process.env.ADMIN_BOOTSTRAP_PASSWORD?.trim() || envTempConfigured);

  if (!isDatabaseConfigured()) {
    const hasTempAdmin = Boolean(previewTempStore.admin) || envTempConfigured;
    const status: SetupStatus = {
      databaseReady: false,
      hasSuperAdmin: hasTempAdmin,
      envBootstrapConfigured,
      setupRequired: !hasTempAdmin,
      message: hasTempAdmin
        ? undefined
        : 'Set temporary sign-in credentials to enter, or configure TEMP_ADMIN_PASSWORD / DATABASE_URL in server secrets.',
    };
    return sendOk(res, status);
  }

  try {
    const adminRes = await query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE r.code = 'SUPER_ADMIN' AND u.is_active = TRUE`,
    );
    const hasSuperAdmin = Number(adminRes.rows[0]?.cnt ?? 0) > 0;
    const status: SetupStatus = {
      databaseReady: true,
      hasSuperAdmin,
      envBootstrapConfigured,
      setupRequired: !hasSuperAdmin,
    };
    return sendOk(res, status);
  } catch (err) {
    const pgErr = err as { code?: string };
    const status: SetupStatus = {
      databaseReady: false,
      hasSuperAdmin: Boolean(previewTempStore.admin) || envTempConfigured,
      envBootstrapConfigured,
      setupRequired: !previewTempStore.admin && !envTempConfigured,
      message: pgErr?.code === '42P01'
        ? 'Connected to PostgreSQL, but migrations have not been run yet. Run npm run db:migrate and npm run db:seed.'
        : 'Unable to reach PostgreSQL database.',
    };
    return sendOk(res, status);
  }
}));

// One-time atomic first-run Super Admin setup/claim route.
// Persists in PostgreSQL when DATABASE_URL is configured; otherwise locks in server memory for temporary preview sign-in.
router.post('/claim-admin', authLimiter, asyncHandler(async (req, res) => {
  const data = claimAdminSchema.parse(req.body);
  const ip = getClientIp(req);
  const userAgent = String(req.headers['user-agent'] ?? '');

  const envOverride = process.env.ADMIN_BOOTSTRAP_PASSWORD?.trim() || process.env.TEMP_ADMIN_PASSWORD?.trim();
  if (envOverride && !timingSafeEqualString(data.password, envOverride)) {
    throw new AppError(403, 'BOOTSTRAP_PASSWORD_MISMATCH', 'Password must match the configured server bootstrap secret.');
  }

  const passwordHash = await hashPassword(data.password);

  if (!isDatabaseConfigured()) {
    if (previewTempStore.admin) {
      throw new AppError(409, 'ALREADY_INITIALIZED', 'Temporary administrator credentials are already set. Please sign in.');
    }
    const email = data.email.toLowerCase();
    const username = data.username.toLowerCase();
    previewTempStore.admin = {
      id: 'temp-preview-admin',
      email,
      username,
      fullName: data.fullName,
      passwordHash,
    };
    const user = buildPreviewUser(email, username, data.fullName);
    const { token } = createPreviewSession(user);
    setSessionCookie(res, token);
    return sendOk(res, { user, token }, 201);
  }

  const userId = await withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(720041991)');
    const existingAdmin = await client.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM users u JOIN roles r ON r.id = u.role_id WHERE r.code = 'SUPER_ADMIN'`,
    );
    if (Number(existingAdmin.rows[0]?.cnt ?? 0) > 0) {
      throw new AppError(409, 'ALREADY_INITIALIZED', 'A Super Administrator account already exists. Please sign in normally.');
    }

    const roleRes = await client.query<{ id: string }>(`SELECT id FROM roles WHERE code = 'SUPER_ADMIN' LIMIT 1`);
    if (!roleRes.rows[0]) {
      throw new AppError(503, 'SEED_MISSING', 'System roles are not seeded yet. Run npm run db:seed first.');
    }

    const insertRes = await client.query<{ id: string }>(
      `INSERT INTO users (email, username, full_name, password_hash, role_id, is_active, last_login_at)
       VALUES ($1, $2, $3, $4, $5, TRUE, NOW())
       RETURNING id`,
      [data.email.toLowerCase(), data.username.toLowerCase(), data.fullName, passwordHash, roleRes.rows[0].id],
    );

    const newId = insertRes.rows[0].id;
    await recordAuditLog({
      userId: newId,
      userEmail: data.email.toLowerCase(),
      action: 'auth.claim_super_admin',
      entityType: 'users',
      entityId: newId,
      ipAddress: ip,
      metadata: { username: data.username.toLowerCase() },
    }, client);

    return newId;
  });

  const { token } = await createSessionForUser(userId, ip, userAgent);
  setSessionCookie(res, token);
  const user = await loadAuthUser(userId);
  return sendOk(res, { user, token }, 201);
}));

router.post('/login', authLimiter, asyncHandler(async (req, res) => {
  const { identifier, password } = loginSchema.parse(req.body);
  const normalized = identifier.toLowerCase();
  const ip = getClientIp(req);
  const userAgent = String(req.headers['user-agent'] ?? '');

  // Temporary preview credentials (env override takes precedence over claimed in-memory hash)
  if (!isDatabaseConfigured()) {
    const envTempPass = process.env.TEMP_ADMIN_PASSWORD?.trim();
    const envTempEmail = (process.env.TEMP_ADMIN_EMAIL?.trim() || 'admin@galaxyinn.co.ke').toLowerCase();
    const envTempUser = envTempEmail.split('@')[0] || 'admin';

    if (envTempPass) {
      const idMatch = normalized === envTempEmail || normalized === envTempUser;
      const passMatch = timingSafeEqualString(password, envTempPass);
      if (!idMatch || !passMatch) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email/username or password.');
      }
      const user = buildPreviewUser(envTempEmail, envTempUser, 'Temporary Administrator');
      const { token } = createPreviewSession(user);
      setSessionCookie(res, token);
      return sendOk(res, { user, token });
    }

    if (previewTempStore.admin) {
      const a = previewTempStore.admin;
      const idMatch = normalized === a.email || normalized === a.username;
      const passMatch = idMatch ? await verifyPassword(password, a.passwordHash) : false;
      if (!idMatch || !passMatch) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email/username or password.');
      }
      const user = buildPreviewUser(a.email, a.username, a.fullName);
      const { token } = createPreviewSession(user);
      setSessionCookie(res, token);
      return sendOk(res, { user, token });
    }

    throw new AppError(503, 'TEMP_LOGIN_NOT_SET', 'Set your temporary sign-in credentials first, or configure DATABASE_URL.');
  }

  const recentFails = await query<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt
     FROM login_attempts
     WHERE identifier = $1 AND succeeded = FALSE AND attempted_at > NOW() - INTERVAL '15 minutes'`,
    [normalized],
  );
  if (Number(recentFails.rows[0]?.cnt ?? 0) >= 8) {
    throw new AppError(429, 'ACCOUNT_THROTTLED', 'Too many failed login attempts. Wait 15 minutes before retrying.');
  }

  const userRes = await query<{
    id: string;
    email: string;
    password_hash: string;
    is_active: boolean;
  }>(
    `SELECT id, email, password_hash, is_active
     FROM users
     WHERE LOWER(email) = $1 OR LOWER(username) = $1
     LIMIT 1`,
    [normalized],
  );

  const account = userRes.rows[0];
  if (!account) {
    await query(
      `INSERT INTO login_attempts (identifier, ip_address, user_agent, succeeded, failure_reason)
       VALUES ($1, $2, $3, FALSE, 'user_not_found')`,
      [normalized, ip, userAgent],
    );
    await recordAuditLog({ action: 'auth.login_failed', entityType: 'users', ipAddress: ip, metadata: { identifier: normalized, reason: 'user_not_found' } });
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email/username or password.');
  }

  if (!account.is_active) {
    await query(
      `INSERT INTO login_attempts (identifier, user_id, ip_address, user_agent, succeeded, failure_reason)
       VALUES ($1, $2, $3, $4, FALSE, 'account_disabled')`,
      [normalized, account.id, ip, userAgent],
    );
    throw new AppError(403, 'ACCOUNT_DISABLED', 'Your account has been deactivated. Contact an administrator.');
  }

  const valid = await verifyPassword(password, account.password_hash);
  if (!valid) {
    await query(
      `INSERT INTO login_attempts (identifier, user_id, ip_address, user_agent, succeeded, failure_reason)
       VALUES ($1, $2, $3, $4, FALSE, 'wrong_password')`,
      [normalized, account.id, ip, userAgent],
    );
    await recordAuditLog({ userId: account.id, userEmail: account.email, action: 'auth.login_failed', entityType: 'users', entityId: account.id, ipAddress: ip, metadata: { reason: 'wrong_password' } });
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email/username or password.');
  }

  await query(
    `INSERT INTO login_attempts (identifier, user_id, ip_address, user_agent, succeeded)
     VALUES ($1, $2, $3, $4, TRUE)`,
    [normalized, account.id, ip, userAgent],
  );
  await query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [account.id]);

  const { token } = await createSessionForUser(account.id, ip, userAgent);
  setSessionCookie(res, token);
  const user = await loadAuthUser(account.id);

  await recordAuditLog({ userId: user.id, userEmail: user.email, action: 'auth.login_succeeded', entityType: 'users', entityId: user.id, ipAddress: ip });
  return sendOk(res, { user, token });
}));

router.post('/logout', asyncHandler(async (req, res) => {
  const token = extractSessionToken(req);
  if (token) {
    const tokenHash = hashToken(token);
    if (isDatabaseConfigured()) {
      await query('UPDATE user_sessions SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL', [tokenHash]).catch(() => {});
    } else {
      previewTempStore.sessions.delete(tokenHash);
    }
  }
  clearSessionCookie(res);
  return sendOk(res, { loggedOut: true });
}));

router.get('/me', requireAuth, asyncHandler(async (req, res) => {
  return sendOk(res, { user: req.user });
}));

export default router;
