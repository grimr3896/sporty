import { Router } from 'express';
import { query, withTransaction } from '../config/database.ts';
import { waiterSchema, waiterSettlementSchema } from '../../shared/schemas/index.ts';
import { roundTo } from '../../shared/constants/index.ts';
import { requireAuth, requirePermission } from '../middleware/auth.ts';
import { AppError, asyncHandler, sendOk, emptyToNull, getClientIp } from '../utils/errors.ts';
import { recordAuditLog } from '../services/audit.service.ts';

const router = Router();
router.use(requireAuth);

router.get('/', requirePermission('waiters.view'), asyncHandler(async (req, res) => {
  const activeOnly = req.query.activeOnly === 'true';
  const where = activeOnly ? 'WHERE w.is_active = TRUE' : '';
  const result = await query(
    `SELECT
       w.*,
       COALESCE(SUM(CASE WHEN t.status IN ('open', 'partial') THEN t.outstanding_amount ELSE 0 END), 0) AS outstanding_balance,
       COUNT(t.id) FILTER (WHERE t.status IN ('open', 'partial'))::int AS open_tab_count,
       COALESCE(SUM(CASE WHEN t.status <> 'voided' THEN t.total_amount ELSE 0 END), 0) AS total_taken,
       COALESCE(SUM(CASE WHEN t.status <> 'voided' THEN t.settled_amount ELSE 0 END), 0) AS total_settled
     FROM waiters w
     LEFT JOIN waiter_tabs t ON t.waiter_id = w.id
     ${where}
     GROUP BY w.id
     ORDER BY w.is_active DESC, outstanding_balance DESC, w.full_name ASC`,
  );

  return sendOk(res, result.rows.map((r) => ({
    id: r.id,
    fullName: r.full_name,
    staffCode: r.staff_code,
    phone: r.phone,
    notes: r.notes,
    isActive: r.is_active,
    outstandingBalance: Number(r.outstanding_balance),
    openTabCount: Number(r.open_tab_count),
    totalTaken: Number(r.total_taken),
    totalSettled: Number(r.total_settled),
    createdAt: r.created_at,
  })));
}));

router.post('/', requirePermission('waiters.manage'), asyncHandler(async (req, res) => {
  const data = waiterSchema.parse(req.body);
  const resIns = await query(
    `INSERT INTO waiters (full_name, staff_code, phone, notes, is_active, created_by)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [data.fullName, emptyToNull(data.staffCode), emptyToNull(data.phone), emptyToNull(data.notes), data.isActive, req.user!.id],
  );
  await recordAuditLog({
    userId: req.user!.id,
    userEmail: req.user!.email,
    action: 'waiter.created',
    entityType: 'waiters',
    entityId: resIns.rows[0].id,
    ipAddress: getClientIp(req),
    metadata: { fullName: data.fullName },
  });
  return sendOk(res, {
    id: resIns.rows[0].id,
    fullName: resIns.rows[0].full_name,
    staffCode: resIns.rows[0].staff_code,
    phone: resIns.rows[0].phone,
    notes: resIns.rows[0].notes,
    isActive: resIns.rows[0].is_active,
    outstandingBalance: 0,
    openTabCount: 0,
    totalTaken: 0,
    totalSettled: 0,
    createdAt: resIns.rows[0].created_at,
  }, 201);
}));

router.put('/:id', requirePermission('waiters.manage'), asyncHandler(async (req, res) => {
  const data = waiterSchema.parse(req.body);
  const resUp = await query(
    `UPDATE waiters SET full_name = $1, staff_code = $2, phone = $3, notes = $4, is_active = $5
     WHERE id = $6 RETURNING *`,
    [data.fullName, emptyToNull(data.staffCode), emptyToNull(data.phone), emptyToNull(data.notes), data.isActive, req.params.id],
  );
  if (!resUp.rows[0]) throw new AppError(404, 'WAITER_NOT_FOUND', 'Waiter not found.');
  await recordAuditLog({
    userId: req.user!.id,
    userEmail: req.user!.email,
    action: 'waiter.updated',
    entityType: 'waiters',
    entityId: req.params.id,
    ipAddress: getClientIp(req),
    metadata: { fullName: data.fullName, isActive: data.isActive },
  });
  return sendOk(res, resUp.rows[0]);
}));

router.get('/:id/statement', requirePermission('waiters.view'), asyncHandler(async (req, res) => {
  const waiterRes = await query('SELECT * FROM waiters WHERE id = $1', [req.params.id]);
  const w = waiterRes.rows[0];
  if (!w) throw new AppError(404, 'WAITER_NOT_FOUND', 'Waiter not found.');

  const tabsRes = await query(
    `SELECT t.*, s.receipt_number, u.full_name AS opened_by_name
     FROM waiter_tabs t
     JOIN sales s ON s.id = t.sale_id
     JOIN users u ON u.id = t.opened_by
     WHERE t.waiter_id = $1
     ORDER BY t.opened_at DESC`,
    [w.id],
  );

  const tabIds = tabsRes.rows.map((t) => t.id);
  let tabItemsMap = new Map<string, unknown[]>();
  if (tabIds.length > 0) {
    const itemsRes = await query(
      `SELECT * FROM waiter_tab_items WHERE tab_id = ANY($1::uuid[]) ORDER BY created_at ASC`,
      [tabIds],
    );
    for (const item of itemsRes.rows) {
      const list = tabItemsMap.get(item.tab_id) ?? [];
      list.push({
        id: item.id,
        productId: item.product_id,
        productName: item.product_name_snapshot,
        sellingUnit: item.selling_unit,
        quantity: Number(item.quantity),
        unitPrice: Number(item.unit_price),
        lineTotal: Number(item.line_total),
      });
      tabItemsMap.set(item.tab_id, list);
    }
  }

  const settlementsRes = await query(
    `SELECT ws.*, s.receipt_number, u.full_name AS recorded_by_name
     FROM waiter_settlements ws
     JOIN sales s ON s.id = ws.sale_id
     JOIN users u ON u.id = ws.recorded_by
     WHERE ws.waiter_id = $1
     ORDER BY ws.settled_at DESC`,
    [w.id],
  );

  const tabs = tabsRes.rows.map((t) => ({
    id: t.id,
    waiterId: t.waiter_id,
    saleId: t.sale_id,
    receiptNumber: t.receipt_number,
    tableLabel: t.table_label,
    totalAmount: Number(t.total_amount),
    settledAmount: Number(t.settled_amount),
    outstandingAmount: Number(t.outstanding_amount),
    status: t.status,
    openedByName: t.opened_by_name,
    openedAt: t.opened_at,
    settledAt: t.settled_at,
    items: tabItemsMap.get(t.id) ?? [],
  }));

  const settlements = settlementsRes.rows.map((s) => ({
    id: s.id,
    waiterId: s.waiter_id,
    tabId: s.tab_id,
    saleId: s.sale_id,
    receiptNumber: s.receipt_number,
    amount: Number(s.amount),
    paymentMethod: s.payment_method,
    referenceCode: s.reference_code,
    notes: s.notes,
    recordedByName: s.recorded_by_name,
    settledAt: s.settled_at,
  }));

  return sendOk(res, {
    waiter: {
      id: w.id,
      fullName: w.full_name,
      staffCode: w.staff_code,
      phone: w.phone,
      notes: w.notes,
      isActive: w.is_active,
    },
    tabs,
    settlements,
  });
}));

router.post('/:id/settlements', requirePermission('waiters.settle'), asyncHandler(async (req, res) => {
  const data = waiterSettlementSchema.parse(req.body);

  const result = await withTransaction(async (client) => {
    const tabRes = await client.query<{
      id: string;
      waiter_id: string;
      sale_id: string;
      total_amount: string;
      settled_amount: string;
      outstanding_amount: string;
      status: string;
    }>('SELECT * FROM waiter_tabs WHERE id = $1 AND waiter_id = $2 FOR UPDATE', [data.tabId, req.params.id]);

    const tab = tabRes.rows[0];
    if (!tab) throw new AppError(404, 'TAB_NOT_FOUND', 'Waiter tab not found.');
    if (tab.status === 'settled' || tab.status === 'voided') {
      throw new AppError(409, 'TAB_CLOSED', `This waiter tab is already ${tab.status}.`);
    }

    const outstanding = Number(tab.outstanding_amount);
    if (data.amount > outstanding + 0.01) {
      throw new AppError(400, 'OVERPAYMENT', `Settlement (${data.amount.toFixed(2)}) exceeds outstanding balance (${outstanding.toFixed(2)}).`);
    }

    const settleAmount = roundTo(Math.min(data.amount, outstanding));
    const newSettled = roundTo(Number(tab.settled_amount) + settleAmount);
    const newOutstanding = roundTo(Math.max(0, Number(tab.total_amount) - newSettled));
    const newStatus = newOutstanding <= 0.01 ? 'settled' : 'partial';

    const shiftRes = await client.query<{ id: string }>(
      `SELECT id FROM cashier_shifts WHERE cashier_id = $1 AND status = 'open' ORDER BY opened_at DESC LIMIT 1`,
      [req.user!.id],
    );
    const activeShiftId = shiftRes.rows[0]?.id ?? null;

    const wsRes = await client.query<{ id: string }>(
      `INSERT INTO waiter_settlements (waiter_id, tab_id, sale_id, amount, payment_method, reference_code, notes, recorded_by, shift_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [tab.waiter_id, tab.id, tab.sale_id, settleAmount, data.paymentMethod, emptyToNull(data.referenceCode), emptyToNull(data.notes), req.user!.id, activeShiftId],
    );

    await client.query(
      `UPDATE waiter_tabs SET settled_amount = $1, outstanding_amount = $2, status = $3, settled_at = $4 WHERE id = $5`,
      [newSettled, newOutstanding, newStatus, newStatus === 'settled' ? new Date().toISOString() : null, tab.id],
    );

    const saleStatus = newStatus === 'settled' ? 'completed' : 'partial';
    await client.query(
      `UPDATE sales SET amount_paid = $1, status = $2, completed_at = COALESCE(completed_at, $3) WHERE id = $4`,
      [newSettled, saleStatus, newStatus === 'settled' ? new Date().toISOString() : null, tab.sale_id],
    );

    await client.query(
      `INSERT INTO sale_payments (sale_id, payment_method, amount, reference_code, received_by, shift_id)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [tab.sale_id, data.paymentMethod, settleAmount, emptyToNull(data.referenceCode), req.user!.id, activeShiftId],
    );

    await client.query(
      `INSERT INTO cash_movements (shift_id, direction, source_type, source_id, payment_method, amount, description, recorded_by)
       VALUES ($1,'in','waiter_settlement',$2,$3,$4,$5,$6)`,
      [activeShiftId, wsRes.rows[0].id, data.paymentMethod, settleAmount, `Waiter tab settlement`, req.user!.id],
    );

    await client.query(
      `INSERT INTO financial_records (record_type, source_type, source_id, payment_method, amount, description, recorded_by)
       VALUES ('revenue','waiter_settlement',$1,$2,$3,'Waiter tab settlement',$4)`,
      [wsRes.rows[0].id, data.paymentMethod, settleAmount, req.user!.id],
    );

    if (activeShiftId) {
      if (data.paymentMethod === 'cash') {
        await client.query('UPDATE cashier_shifts SET total_cash_sales = total_cash_sales + $1, expected_cash = expected_cash + $1 WHERE id = $2', [settleAmount, activeShiftId]);
      } else if (data.paymentMethod === 'mpesa') {
        await client.query('UPDATE cashier_shifts SET total_mpesa_sales = total_mpesa_sales + $1 WHERE id = $2', [settleAmount, activeShiftId]);
      } else if (data.paymentMethod === 'card') {
        await client.query('UPDATE cashier_shifts SET total_card_sales = total_card_sales + $1 WHERE id = $2', [settleAmount, activeShiftId]);
      }
    }

    await recordAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      action: 'waiter.tab_settled',
      entityType: 'waiter_tabs',
      entityId: tab.id,
      ipAddress: getClientIp(req),
      metadata: { waiterId: tab.waiter_id, settleAmount, newOutstanding, newStatus, paymentMethod: data.paymentMethod },
    }, client);

    return { settlementId: wsRes.rows[0].id, tabId: tab.id, settledAmount: newSettled, outstandingAmount: newOutstanding, status: newStatus };
  });

  return sendOk(res, result, 201);
}));

export default router;
