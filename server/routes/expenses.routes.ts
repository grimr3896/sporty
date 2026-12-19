import { Router } from 'express';
import { query, withTransaction } from '../config/database.ts';
import { expenseSchema } from '../../shared/schemas/index.ts';
import { requireAuth, requirePermission } from '../middleware/auth.ts';
import { asyncHandler, sendOk, emptyToNull, getClientIp } from '../utils/errors.ts';
import { recordAuditLog } from '../services/audit.service.ts';

const router = Router();
router.use(requireAuth);

router.get('/categories', asyncHandler(async (_req, res) => {
  const result = await query('SELECT * FROM expense_categories WHERE is_active = TRUE ORDER BY name ASC');
  return sendOk(res, result.rows.map((r) => ({ id: r.id, name: r.name, description: r.description })));
}));

router.get('/', requirePermission('expenses.view'), asyncHandler(async (req, res) => {
  const from = typeof req.query.from === 'string' ? req.query.from.trim() : '';
  const to = typeof req.query.to === 'string' ? req.query.to.trim() : '';
  const conditions: string[] = [];
  const params: unknown[] = [];
  if (from) {
    params.push(from);
    conditions.push(`e.expense_date >= $${params.length}::date`);
  }
  if (to) {
    params.push(to);
    conditions.push(`e.expense_date <= $${params.length}::date`);
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const result = await query(
    `SELECT e.*, ec.name AS category_name, sp.name AS supplier_name, u.full_name AS recorded_by_name
     FROM expenses e
     LEFT JOIN expense_categories ec ON ec.id = e.category_id
     LEFT JOIN suppliers sp ON sp.id = e.supplier_id
     JOIN users u ON u.id = e.recorded_by
     ${where}
     ORDER BY e.expense_date DESC, e.created_at DESC
     LIMIT 200`,
    params,
  );
  return sendOk(res, result.rows.map((r) => ({
    id: r.id,
    categoryId: r.category_id,
    categoryName: r.category_name,
    shiftId: r.shift_id,
    supplierId: r.supplier_id,
    supplierName: r.supplier_name,
    expenseType: r.expense_type,
    title: r.title,
    amount: Number(r.amount),
    paymentMethod: r.payment_method,
    referenceNumber: r.reference_number,
    expenseDate: r.expense_date,
    notes: r.notes,
    recordedByName: r.recorded_by_name,
    createdAt: r.created_at,
  })));
}));

router.post('/', requirePermission('expenses.manage'), asyncHandler(async (req, res) => {
  const data = expenseSchema.parse(req.body);
  const created = await withTransaction(async (client) => {
    let shiftId: string | null = null;
    if (data.deductFromShift && data.paymentMethod === 'cash') {
      const sRes = await client.query<{ id: string }>(
        `SELECT id FROM cashier_shifts WHERE cashier_id = $1 AND status = 'open' FOR UPDATE`,
        [req.user!.id],
      );
      shiftId = sRes.rows[0]?.id ?? null;
    }

    const ins = await client.query(
      `INSERT INTO expenses (
        category_id, shift_id, supplier_id, expense_type, title, amount, payment_method, reference_number, expense_date, notes, recorded_by
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [
        emptyToNull(data.categoryId),
        shiftId,
        emptyToNull(data.supplierId),
        data.expenseType,
        data.title,
        data.amount,
        data.paymentMethod,
        emptyToNull(data.referenceNumber),
        data.expenseDate,
        emptyToNull(data.notes),
        req.user!.id,
      ],
    );
    const expense = ins.rows[0];

    await client.query(
      `INSERT INTO cash_movements (shift_id, direction, source_type, source_id, payment_method, amount, description, recorded_by)
       VALUES ($1,'out',$2,$3,$4,$5,$6,$7)`,
      [
        shiftId,
        data.expenseType === 'withdrawal' ? 'withdrawal' : 'expense',
        expense.id,
        data.paymentMethod,
        data.amount,
        data.title,
        req.user!.id,
      ],
    );

    const recordType = data.expenseType === 'supplier_payment'
      ? 'supplier_payment'
      : data.expenseType === 'withdrawal'
        ? 'withdrawal'
        : 'expense';

    await client.query(
      `INSERT INTO financial_records (record_type, source_type, source_id, payment_method, amount, record_date, description, recorded_by)
       VALUES ($1,'expense',$2,$3,$4,$5,$6,$7)`,
      [recordType, expense.id, data.paymentMethod, -data.amount, data.expenseDate, data.title, req.user!.id],
    );

    if (shiftId) {
      if (data.expenseType === 'withdrawal') {
        await client.query(
          'UPDATE cashier_shifts SET total_withdrawals = total_withdrawals + $1, expected_cash = expected_cash - $1 WHERE id = $2',
          [data.amount, shiftId],
        );
      } else {
        await client.query(
          'UPDATE cashier_shifts SET total_expenses = total_expenses + $1, expected_cash = expected_cash - $1 WHERE id = $2',
          [data.amount, shiftId],
        );
      }
      await client.query(
        `INSERT INTO shift_cash_movements (shift_id, movement_type, amount, description, reference_type, reference_id, recorded_by)
         VALUES ($1,$2,$3,$4,'expense',$5,$6)`,
        [shiftId, data.expenseType === 'withdrawal' ? 'withdrawal' : 'expense', data.amount, data.title, expense.id, req.user!.id],
      );
    }

    await recordAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      action: 'expense.recorded',
      entityType: 'expenses',
      entityId: expense.id,
      ipAddress: getClientIp(req),
      metadata: { title: data.title, amount: data.amount, expenseType: data.expenseType, paymentMethod: data.paymentMethod },
    }, client);

    return expense;
  });

  return sendOk(res, { id: created.id, title: created.title, amount: Number(created.amount) }, 201);
}));

export default router;
