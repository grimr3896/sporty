import { Router } from 'express';
import { query, withTransaction } from '../config/database.ts';
import { openShiftSchema, closeShiftSchema, shiftMovementSchema, reconcileShiftSchema } from '../../shared/schemas/index.ts';
import { roundTo } from '../../shared/constants/index.ts';
import { requireAuth, requirePermission } from '../middleware/auth.ts';
import { AppError, asyncHandler, sendOk, emptyToNull, getClientIp } from '../utils/errors.ts';
import { recordAuditLog } from '../services/audit.service.ts';

const router = Router();
router.use(requireAuth);

function mapShift(r: Record<string, unknown>) {
  return {
    id: r.id,
    shiftCode: r.shift_code,
    cashierId: r.cashier_id,
    cashierName: r.cashier_name,
    status: r.status,
    openingCash: Number(r.opening_cash),
    expectedCash: Number(r.expected_cash),
    closingCash: r.closing_cash !== null ? Number(r.closing_cash) : null,
    cashVariance: r.cash_variance !== null ? Number(r.cash_variance) : null,
    totalCashSales: Number(r.total_cash_sales),
    totalMpesaSales: Number(r.total_mpesa_sales),
    totalCardSales: Number(r.total_card_sales),
    totalExpenses: Number(r.total_expenses),
    totalWithdrawals: Number(r.total_withdrawals),
    notes: r.notes,
    openedAt: r.opened_at,
    closedAt: r.closed_at,
    approvalStatus: r.approval_status ?? null,
    reviewNotes: r.review_notes ?? null,
    reviewedByName: r.reviewed_by_name ?? null,
  };
}

router.get('/current', requirePermission('shifts.operate'), asyncHandler(async (req, res) => {
  const result = await query(
    `SELECT s.*, u.full_name AS cashier_name
     FROM cashier_shifts s
     JOIN users u ON u.id = s.cashier_id
     WHERE s.cashier_id = $1 AND s.status = 'open'
     ORDER BY s.opened_at DESC
     LIMIT 1`,
    [req.user!.id],
  );
  if (!result.rows[0]) return sendOk(res, null);

  const movementsRes = await query(
    `SELECT m.*, u.full_name AS recorded_by_name
     FROM shift_cash_movements m
     JOIN users u ON u.id = m.recorded_by
     WHERE m.shift_id = $1
     ORDER BY m.created_at DESC`,
    [result.rows[0].id],
  );

  return sendOk(res, {
    ...mapShift(result.rows[0]),
    movements: movementsRes.rows.map((m) => ({
      id: m.id,
      movementType: m.movement_type,
      amount: Number(m.amount),
      description: m.description,
      recordedByName: m.recorded_by_name,
      createdAt: m.created_at,
    })),
  });
}));

router.post('/open', requirePermission('shifts.operate'), asyncHandler(async (req, res) => {
  const data = openShiftSchema.parse(req.body);
  const shift = await withTransaction(async (client) => {
    const existing = await client.query<{ id: string }>(
      `SELECT id FROM cashier_shifts WHERE cashier_id = $1 AND status = 'open' LIMIT 1`,
      [req.user!.id],
    );
    if (existing.rows[0]) {
      throw new AppError(409, 'SHIFT_ALREADY_OPEN', 'You already have an open cashier shift. Close it before opening a new one.');
    }

    const code = `SHF-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(100 + Math.random() * 900)}`;
    const ins = await client.query(
      `INSERT INTO cashier_shifts (shift_code, cashier_id, status, opening_cash, expected_cash, notes)
       VALUES ($1,$2,'open',$3,$3,$4) RETURNING *`,
      [code, req.user!.id, data.openingCash, emptyToNull(data.notes)],
    );

    if (data.openingCash > 0) {
      await client.query(
        `INSERT INTO cash_movements (shift_id, direction, source_type, source_id, payment_method, amount, description, recorded_by)
         VALUES ($1,'in','float',$1,'cash',$2,$3,$4)`,
        [ins.rows[0].id, data.openingCash, `Opening float ${code}`, req.user!.id],
      );
    }

    await recordAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      action: 'shift.opened',
      entityType: 'cashier_shifts',
      entityId: ins.rows[0].id,
      ipAddress: getClientIp(req),
      metadata: { shiftCode: code, openingCash: data.openingCash },
    }, client);

    return ins.rows[0];
  });

  return sendOk(res, mapShift({ ...shift, cashier_name: req.user!.fullName }), 201);
}));

router.post('/movements', requirePermission('shifts.operate'), asyncHandler(async (req, res) => {
  const data = shiftMovementSchema.parse(req.body);
  const result = await withTransaction(async (client) => {
    const sRes = await client.query<{ id: string; shift_code: string }>(
      `SELECT id, shift_code FROM cashier_shifts WHERE cashier_id = $1 AND status = 'open' FOR UPDATE`,
      [req.user!.id],
    );
    const shift = sRes.rows[0];
    if (!shift) throw new AppError(400, 'NO_OPEN_SHIFT', 'Open a cashier shift before recording cash drawer movements.');

    const mvRes = await client.query(
      `INSERT INTO shift_cash_movements (shift_id, movement_type, amount, description, recorded_by)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [shift.id, data.movementType, data.amount, data.description, req.user!.id],
    );

    if (data.movementType === 'expense') {
      await client.query('UPDATE cashier_shifts SET total_expenses = total_expenses + $1, expected_cash = expected_cash - $1 WHERE id = $2', [data.amount, shift.id]);
    } else if (data.movementType === 'withdrawal') {
      await client.query('UPDATE cashier_shifts SET total_withdrawals = total_withdrawals + $1, expected_cash = expected_cash - $1 WHERE id = $2', [data.amount, shift.id]);
    } else {
      await client.query('UPDATE cashier_shifts SET expected_cash = expected_cash + $1 WHERE id = $2', [data.amount, shift.id]);
    }

    const direction = data.movementType === 'expense' || data.movementType === 'withdrawal' ? 'out' : 'in';
    const src = data.movementType === 'expense' ? 'expense' : data.movementType === 'withdrawal' ? 'withdrawal' : 'float';
    await client.query(
      `INSERT INTO cash_movements (shift_id, direction, source_type, source_id, payment_method, amount, description, recorded_by)
       VALUES ($1,$2,$3,$4,'cash',$5,$6,$7)`,
      [shift.id, direction, src, mvRes.rows[0].id, data.amount, data.description, req.user!.id],
    );

    return mvRes.rows[0];
  });
  return sendOk(res, result, 201);
}));

router.post('/close', requirePermission('shifts.operate'), asyncHandler(async (req, res) => {
  const data = closeShiftSchema.parse(req.body);
  const closed = await withTransaction(async (client) => {
    const sRes = await client.query(
      `SELECT * FROM cashier_shifts WHERE cashier_id = $1 AND status = 'open' FOR UPDATE`,
      [req.user!.id],
    );
    const shift = sRes.rows[0];
    if (!shift) throw new AppError(400, 'NO_OPEN_SHIFT', 'No open cashier shift found to close.');

    const expected = roundTo(Number(shift.expected_cash));
    const variance = roundTo(data.closingCash - expected);

    const upd = await client.query(
      `UPDATE cashier_shifts SET status = 'closed', closing_cash = $1, cash_variance = $2, notes = COALESCE($3, notes), closed_at = NOW()
       WHERE id = $4 RETURNING *`,
      [data.closingCash, variance, emptyToNull(data.notes), shift.id],
    );

    await client.query(
      `INSERT INTO shift_reconciliations (shift_id, expected_cash, actual_cash, variance, approval_status)
       VALUES ($1,$2,$3,$4,'pending')
       ON CONFLICT (shift_id) DO UPDATE SET expected_cash = EXCLUDED.expected_cash, actual_cash = EXCLUDED.actual_cash, variance = EXCLUDED.variance`,
      [shift.id, expected, data.closingCash, variance],
    );

    await recordAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      action: 'shift.closed',
      entityType: 'cashier_shifts',
      entityId: shift.id,
      ipAddress: getClientIp(req),
      metadata: { shiftCode: shift.shift_code, expectedCash: expected, closingCash: data.closingCash, variance },
    }, client);

    return upd.rows[0];
  });

  return sendOk(res, mapShift({ ...closed, cashier_name: req.user!.fullName, approval_status: 'pending' }));
}));

router.get('/history', requireAuth, asyncHandler(async (req, res) => {
  const canViewAll = req.user!.role === 'SUPER_ADMIN' || req.user!.permissions.includes('shifts.view_all');
  const params: unknown[] = [];
  const where = canViewAll ? '' : (params.push(req.user!.id), 'WHERE s.cashier_id = $1');

  const result = await query(
    `SELECT s.*, u.full_name AS cashier_name, r.approval_status, r.review_notes, rev.full_name AS reviewed_by_name
     FROM cashier_shifts s
     JOIN users u ON u.id = s.cashier_id
     LEFT JOIN shift_reconciliations r ON r.shift_id = s.id
     LEFT JOIN users rev ON rev.id = r.reviewed_by
     ${where}
     ORDER BY s.opened_at DESC
     LIMIT 100`,
    params,
  );
  return sendOk(res, result.rows.map(mapShift));
}));

router.post('/:id/reconcile', requirePermission('shifts.reconcile'), asyncHandler(async (req, res) => {
  const data = reconcileShiftSchema.parse(req.body);
  await withTransaction(async (client) => {
    const sRes = await client.query('SELECT id, status, shift_code FROM cashier_shifts WHERE id = $1 FOR UPDATE', [req.params.id]);
    const shift = sRes.rows[0];
    if (!shift) throw new AppError(404, 'SHIFT_NOT_FOUND', 'Shift not found.');
    if (shift.status === 'open') throw new AppError(400, 'SHIFT_OPEN', 'Cannot reconcile a shift that is still open.');

    await client.query(
      `UPDATE shift_reconciliations SET approval_status = $1, review_notes = $2, reviewed_by = $3, reviewed_at = NOW()
       WHERE shift_id = $4`,
      [data.approvalStatus, emptyToNull(data.reviewNotes), req.user!.id, shift.id],
    );
    await client.query(
      `UPDATE cashier_shifts SET status = $1 WHERE id = $2`,
      [data.approvalStatus === 'approved' ? 'reconciled' : 'closed', shift.id],
    );

    await recordAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      action: 'shift.reconciled',
      entityType: 'cashier_shifts',
      entityId: shift.id,
      ipAddress: getClientIp(req),
      metadata: { approvalStatus: data.approvalStatus, shiftCode: shift.shift_code },
    }, client);
  });

  return sendOk(res, { shiftId: req.params.id, approvalStatus: data.approvalStatus });
}));

export default router;
