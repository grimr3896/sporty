import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../config/database.ts';
import {
  createUserSchema,
  updateUserSchema,
  businessSettingsSchema,
  receiptSettingsSchema,
} from '../../shared/schemas/index.ts';
import { hashPassword } from '../utils/crypto.ts';
import { requireAuth, requirePermission } from '../middleware/auth.ts';
import { AppError, asyncHandler, sendOk, emptyToNull, getClientIp } from '../utils/errors.ts';
import { recordAuditLog } from '../services/audit.service.ts';

const router = Router();
router.use(requireAuth);

// --- Business & Receipt Settings ---
router.get('/settings', asyncHandler(async (_req, res) => {
  const [bizRes, rcptRes, hrsRes] = await Promise.all([
    query('SELECT * FROM business_settings WHERE id = 1'),
    query('SELECT * FROM business_receipt_settings WHERE id = 1'),
    query('SELECT * FROM business_operating_hours ORDER BY day_of_week ASC'),
  ]);
  const b = bizRes.rows[0];
  const r = rcptRes.rows[0];
  return sendOk(res, {
    business: b ? {
      businessName: b.business_name,
      tagline: b.tagline,
      logoUrl: b.logo_url,
      contactPhone: b.contact_phone,
      contactEmail: b.contact_email,
      location: b.location,
      taxPin: b.tax_pin,
      currencyCode: b.currency_code,
      currencySymbol: b.currency_symbol,
      taxEnabled: b.tax_enabled,
      taxRatePercent: Number(b.tax_rate_percent),
      pricesIncludeTax: b.prices_include_tax,
      timezone: b.timezone,
    } : null,
    receipt: r ? {
      headerText: r.header_text,
      footerText: r.footer_text,
      showLogo: r.show_logo,
      showCashierName: r.show_cashier_name,
      showWaiterName: r.show_waiter_name,
      showTaxBreakdown: r.show_tax_breakdown,
      showBarcode: r.show_barcode,
      receiptPrefix: r.receipt_prefix,
      paperWidthMm: r.paper_width_mm,
    } : null,
    operatingHours: hrsRes.rows.map((h) => ({
      dayOfWeek: h.day_of_week,
      dayName: h.day_name,
      isClosed: h.is_closed,
      openTime: String(h.open_time).slice(0, 5),
      closeTime: String(h.close_time).slice(0, 5),
    })),
  });
}));

router.put('/settings/business', requirePermission('settings.manage'), asyncHandler(async (req, res) => {
  const data = businessSettingsSchema.parse(req.body);
  await query(
    `UPDATE business_settings SET
      business_name=$1, tagline=$2, logo_url=$3, contact_phone=$4, contact_email=$5,
      location=$6, tax_pin=$7, currency_code=$8, currency_symbol=$9, tax_enabled=$10,
      tax_rate_percent=$11, prices_include_tax=$12, timezone=$13, updated_by=$14
     WHERE id = 1`,
    [
      data.businessName, emptyToNull(data.tagline), emptyToNull(data.logoUrl),
      emptyToNull(data.contactPhone), emptyToNull(data.contactEmail), emptyToNull(data.location),
      emptyToNull(data.taxPin), data.currencyCode, data.currencySymbol, data.taxEnabled,
      data.taxRatePercent, data.pricesIncludeTax, data.timezone, req.user!.id,
    ],
  );
  await recordAuditLog({
    userId: req.user!.id, userEmail: req.user!.email,
    action: 'settings.business_updated', entityType: 'business_settings', entityId: '1', ipAddress: getClientIp(req),
  });
  return sendOk(res, { saved: true });
}));

router.put('/settings/receipt', requirePermission('settings.manage'), asyncHandler(async (req, res) => {
  const data = receiptSettingsSchema.parse(req.body);
  await query(
    `UPDATE business_receipt_settings SET
      header_text=$1, footer_text=$2, show_logo=$3, show_cashier_name=$4, show_waiter_name=$5,
      show_tax_breakdown=$6, show_barcode=$7, receipt_prefix=$8, paper_width_mm=$9
     WHERE id = 1`,
    [
      emptyToNull(data.headerText), emptyToNull(data.footerText), data.showLogo,
      data.showCashierName, data.showWaiterName, data.showTaxBreakdown, data.showBarcode,
      data.receiptPrefix, data.paperWidthMm,
    ],
  );
  return sendOk(res, { saved: true });
}));

// --- Users & Roles ---
router.get('/users', requirePermission('users.manage'), asyncHandler(async (_req, res) => {
  const result = await query(
    `SELECT u.id, u.email, u.username, u.full_name, u.phone, u.is_active, u.last_login_at, u.created_at,
            r.code AS role_code, r.name AS role_name
     FROM users u JOIN roles r ON r.id = u.role_id
     ORDER BY u.created_at ASC`,
  );
  return sendOk(res, result.rows.map((u) => ({
    id: u.id,
    email: u.email,
    username: u.username,
    fullName: u.full_name,
    phone: u.phone,
    role: u.role_code,
    roleName: u.role_name,
    isActive: u.is_active,
    lastLoginAt: u.last_login_at,
    createdAt: u.created_at,
  })));
}));

router.post('/users', requirePermission('users.manage'), asyncHandler(async (req, res) => {
  const data = createUserSchema.parse(req.body);
  const roleRes = await query<{ id: string }>('SELECT id FROM roles WHERE code = $1', [data.roleCode]);
  if (!roleRes.rows[0]) throw new AppError(400, 'INVALID_ROLE', 'Invalid role code.');

  const passwordHash = await hashPassword(data.password);
  const ins = await query(
    `INSERT INTO users (email, username, full_name, phone, password_hash, role_id, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, email, username, full_name`,
    [data.email.toLowerCase(), data.username.toLowerCase(), data.fullName, emptyToNull(data.phone), passwordHash, roleRes.rows[0].id, req.user!.id],
  );

  await recordAuditLog({
    userId: req.user!.id, userEmail: req.user!.email,
    action: 'user.created', entityType: 'users', entityId: ins.rows[0].id, ipAddress: getClientIp(req),
    metadata: { email: data.email.toLowerCase(), roleCode: data.roleCode },
  });
  return sendOk(res, ins.rows[0], 201);
}));

router.put('/users/:id', requirePermission('users.manage'), asyncHandler(async (req, res) => {
  const data = updateUserSchema.parse(req.body);
  await withTransaction(async (client) => {
    let roleId: string | null = null;
    if (data.roleCode) {
      const roleRes = await client.query<{ id: string }>('SELECT id FROM roles WHERE code = $1', [data.roleCode]);
      if (!roleRes.rows[0]) throw new AppError(400, 'INVALID_ROLE', 'Invalid role.');
      roleId = roleRes.rows[0].id;
    }

    const updates: string[] = [];
    const params: unknown[] = [];
    if (data.fullName !== undefined) { params.push(data.fullName); updates.push(`full_name = $${params.length}`); }
    if (data.phone !== undefined) { params.push(emptyToNull(data.phone)); updates.push(`phone = $${params.length}`); }
    if (roleId !== null) { params.push(roleId); updates.push(`role_id = $${params.length}`); }
    if (data.isActive !== undefined) { params.push(data.isActive); updates.push(`is_active = $${params.length}`); }
    if (data.newPassword && data.newPassword.length >= 8) {
      const hash = await hashPassword(data.newPassword);
      params.push(hash);
      updates.push(`password_hash = $${params.length}`);
    }
    if (updates.length === 0) return;

    params.push(req.params.id);
    const upRes = await client.query(`UPDATE users SET ${updates.join(', ')} WHERE id = $${params.length} RETURNING id`, params);
    if (!upRes.rows[0]) throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');

    if (data.isActive === false) {
      await client.query('UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [req.params.id]);
    }

    await recordAuditLog({
      userId: req.user!.id, userEmail: req.user!.email,
      action: 'user.updated', entityType: 'users', entityId: req.params.id, ipAddress: getClientIp(req),
      metadata: { roleCode: data.roleCode, isActive: data.isActive, passwordReset: Boolean(data.newPassword) },
    }, client);
  });
  return sendOk(res, { updated: true });
}));

router.get('/roles', requirePermission('users.manage'), asyncHandler(async (_req, res) => {
  const [rolesRes, permsRes, mapRes] = await Promise.all([
    query('SELECT * FROM roles ORDER BY code ASC'),
    query('SELECT * FROM permissions ORDER BY module ASC, code ASC'),
    query('SELECT role_id, permission_id FROM role_permissions'),
  ]);
  const mapByRole = new Map<string, string[]>();
  for (const m of mapRes.rows) {
    const arr = mapByRole.get(m.role_id) ?? [];
    arr.push(m.permission_id);
    mapByRole.set(m.role_id, arr);
  }
  return sendOk(res, {
    roles: rolesRes.rows.map((r) => ({
      id: r.id, code: r.code, name: r.name, description: r.description, permissionIds: mapByRole.get(r.id) ?? [],
    })),
    permissions: permsRes.rows.map((p) => ({
      id: p.id, code: p.code, module: p.module, description: p.description,
    })),
  });
}));

router.put('/roles/:roleId/permissions', requirePermission('users.manage'), asyncHandler(async (req, res) => {
  const schema = z.object({ permissionIds: z.array(z.string().uuid()) });
  const { permissionIds } = schema.parse(req.body);
  await withTransaction(async (client) => {
    const rRes = await client.query<{ code: string }>('SELECT code FROM roles WHERE id = $1', [req.params.roleId]);
    if (!rRes.rows[0]) throw new AppError(404, 'ROLE_NOT_FOUND', 'Role not found.');
    if (rRes.rows[0].code === 'SUPER_ADMIN') {
      throw new AppError(400, 'LOCKED_ROLE', 'SUPER_ADMIN retains all permissions permanently.');
    }
    await client.query('DELETE FROM role_permissions WHERE role_id = $1', [req.params.roleId]);
    for (const pid of permissionIds) {
      await client.query('INSERT INTO role_permissions (role_id, permission_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [req.params.roleId, pid]);
    }
    await recordAuditLog({
      userId: req.user!.id, userEmail: req.user!.email,
      action: 'role.permissions_updated', entityType: 'roles', entityId: req.params.roleId, ipAddress: getClientIp(req),
      metadata: { roleCode: rRes.rows[0].code, permissionCount: permissionIds.length },
    }, client);
  });
  return sendOk(res, { saved: true });
}));

// --- Audit Logs ---
router.get('/audit-logs', requirePermission('audit.view'), asyncHandler(async (req, res) => {
  const action = typeof req.query.action === 'string' ? req.query.action.trim() : '';
  const limit = Math.min(300, Math.max(20, Number(req.query.limit ?? 100) || 100));
  const params: unknown[] = [];
  let where = '';
  if (action) {
    params.push(`%${action.toLowerCase()}%`);
    where = 'WHERE LOWER(action) LIKE $1 OR LOWER(entity_type) LIKE $1';
  }
  params.push(limit);
  const result = await query(
    `SELECT * FROM audit_logs ${where} ORDER BY created_at DESC LIMIT $${params.length}`,
    params,
  );
  return sendOk(res, result.rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    userEmail: r.user_email,
    action: r.action,
    entityType: r.entity_type,
    entityId: r.entity_id,
    ipAddress: r.ip_address,
    metadata: r.metadata ?? {},
    createdAt: r.created_at,
  })));
}));

export default router;
