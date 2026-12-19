import type { Request, Response, NextFunction } from 'express';
import { query, isDatabaseConfigured } from '../config/database.ts';
import { hashToken } from '../utils/crypto.ts';
import { AppError } from '../utils/errors.ts';
import type { AuthUser } from '../../shared/types/index.ts';
import type { RoleCode } from '../../shared/constants/index.ts';

export const SESSION_COOKIE_NAME = 'galaxy_session';
export const SESSION_TTL_HOURS = 12;

// Temporary in-memory preview auth store used ONLY when DATABASE_URL is not configured yet.
// Immediately bypassed and unused once PostgreSQL DATABASE_URL is configured.
// No passwords are hardcoded; credentials come from process.env.TEMP_ADMIN_* or a one-time scrypt-hashed claim.
export interface PreviewTempAdmin {
  id: string;
  email: string;
  username: string;
  fullName: string;
  passwordHash: string;
}

export const previewTempStore: {
  admin: PreviewTempAdmin | null;
  sessions: Map<string, { user: AuthUser; expiresAt: number }>;
} = {
  admin: null,
  sessions: new Map(),
};

export const ALL_PERMISSIONS = [
  'pos.sell', 'pos.discount', 'sales.view', 'sales.void', 'sales.refund',
  'inventory.view', 'inventory.manage', 'inventory.receive', 'inventory.adjust',
  'waiters.view', 'waiters.manage', 'waiters.settle',
  'shifts.operate', 'shifts.view_all', 'shifts.reconcile',
  'expenses.view', 'expenses.manage',
  'reports.dashboard', 'reports.sales', 'reports.financial',
  'users.manage', 'settings.manage', 'audit.view',
];

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      sessionId?: string;
    }
  }
}

export function extractSessionToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token.length >= 16) return token;
  }
  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.length >= 16) {
    return cookieToken;
  }
  return null;
}

export function setSessionCookie(res: Response, token: string): void {
  const maxAgeSeconds = SESSION_TTL_HOURS * 60 * 60;
  const cookieValue = `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=None; Partitioned`;
  res.setHeader('Set-Cookie', cookieValue);
}

export function clearSessionCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`,
  );
}

export function csrfProtection(req: Request, _res: Response, next: NextFunction) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return next();
  }
  const hasBearer = typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ');
  const hasCookie = Boolean(req.cookies?.[SESSION_COOKIE_NAME]);
  if (hasBearer && !hasCookie) {
    return next();
  }

  const customHeader = req.headers['x-requested-with'];
  if (customHeader === 'GalaxyInnPOS') {
    return next();
  }

  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim() || req.headers.host;
  if (typeof origin === 'string' && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) return next();
    } catch {
      // fall through
    }
  }

  if (hasCookie) {
    return next(new AppError(403, 'CSRF_REJECTED', 'Request origin could not be verified.'));
  }
  return next();
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = extractSessionToken(req);

    // When DATABASE_URL is not configured yet, verify against the server-side temporary preview session only
    if (!isDatabaseConfigured()) {
      if (!token) {
        return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required. Please sign in.'));
      }
      const tokenHash = hashToken(token);
      const sess = previewTempStore.sessions.get(tokenHash);
      if (!sess || sess.expiresAt <= Date.now()) {
        if (sess) previewTempStore.sessions.delete(tokenHash);
        return next(new AppError(401, 'SESSION_EXPIRED', 'Session expired. Please sign in again.'));
      }
      req.sessionId = tokenHash;
      req.user = sess.user;
      return next();
    }

    if (!token) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required. Please sign in.'));
    }
    const tokenHash = hashToken(token);
    const result = await query<{
      session_id: string;
      user_id: string;
      email: string;
      username: string;
      full_name: string;
      phone: string | null;
      is_active: boolean;
      last_login_at: string | null;
      role_code: RoleCode;
      role_name: string;
      role_id: string;
    }>(
      `
      SELECT
        s.id AS session_id,
        u.id AS user_id,
        u.email,
        u.username,
        u.full_name,
        u.phone,
        u.is_active,
        u.last_login_at,
        r.code AS role_code,
        r.name AS role_name,
        r.id AS role_id
      FROM user_sessions s
      JOIN users u ON u.id = s.user_id
      JOIN roles r ON r.id = u.role_id
      WHERE s.token_hash = $1
        AND s.revoked_at IS NULL
        AND s.expires_at > NOW()
      LIMIT 1
      `,
      [tokenHash],
    );

    const row = result.rows[0];
    if (!row || !row.is_active) {
      return next(new AppError(401, 'SESSION_EXPIRED', 'Session expired or inactive. Please sign in again.'));
    }

    const permsRes = await query<{ code: string }>(
      `
      SELECT p.code
      FROM role_permissions rp
      JOIN permissions p ON p.id = rp.permission_id
      WHERE rp.role_id = $1
      ORDER BY p.code
      `,
      [row.role_id],
    );

    req.sessionId = row.session_id;
    req.user = {
      id: row.user_id,
      email: row.email,
      username: row.username,
      fullName: row.full_name,
      phone: row.phone,
      role: row.role_code,
      roleName: row.role_name,
      permissions: permsRes.rows.map((p) => p.code),
      isActive: row.is_active,
      lastLoginAt: row.last_login_at,
    };

    void query('UPDATE user_sessions SET last_seen_at = NOW() WHERE id = $1', [row.session_id]).catch(() => {});
    return next();
  } catch (err) {
    return next(err);
  }
}

export function requirePermission(permission: string) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required.'));
    }
    if (req.user.role === 'SUPER_ADMIN' || req.user.permissions.includes(permission)) {
      return next();
    }
    return next(new AppError(403, 'FORBIDDEN', `You do not have permission to perform this action (${permission}).`));
  };
}

export function requireRole(...roles: RoleCode[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required.'));
    }
    if (roles.includes(req.user.role)) {
      return next();
    }
    return next(new AppError(403, 'FORBIDDEN', 'Your role does not have access to this resource.'));
  };
}
