import { Router } from 'express';
import { query, withTransaction } from '../config/database.ts';
import { createSaleSchema, refundSaleSchema, voidSaleSchema } from '../../shared/schemas/index.ts';
import { calculateShotConversion, roundTo } from '../../shared/constants/index.ts';
import { requireAuth, requirePermission } from '../middleware/auth.ts';
import { AppError, asyncHandler, sendOk, emptyToNull, getClientIp } from '../utils/errors.ts';
import { recordAuditLog } from '../services/audit.service.ts';

const router = Router();
router.use(requireAuth);

async function fetchSaleDetail(saleId: string) {
  const saleRes = await query(
    `SELECT s.*, u.full_name AS cashier_name, w.full_name AS waiter_name
     FROM sales s
     JOIN users u ON u.id = s.cashier_id
     LEFT JOIN waiters w ON w.id = s.waiter_id
     WHERE s.id = $1`,
    [saleId],
  );
  const s = saleRes.rows[0];
  if (!s) throw new AppError(404, 'SALE_NOT_FOUND', 'Sale not found.');

  const [itemsRes, paymentsRes] = await Promise.all([
    query('SELECT * FROM sale_items WHERE sale_id = $1 ORDER BY created_at ASC', [saleId]),
    query(
      `SELECT sp.*, u.full_name AS received_by_name
       FROM sale_payments sp
       LEFT JOIN users u ON u.id = sp.received_by
       WHERE sp.sale_id = $1 ORDER BY sp.paid_at ASC`,
      [saleId],
    ),
  ]);

  return {
    id: s.id,
    receiptNumber: s.receipt_number,
    cashierId: s.cashier_id,
    cashierName: s.cashier_name,
    shiftId: s.shift_id,
    waiterId: s.waiter_id,
    waiterName: s.waiter_name,
    customerName: s.customer_name,
    tableLabel: s.table_label,
    saleType: s.sale_type,
    status: s.status,
    subtotal: Number(s.subtotal),
    discountTotal: Number(s.discount_total),
    taxTotal: Number(s.tax_total),
    totalAmount: Number(s.total_amount),
    amountPaid: Number(s.amount_paid),
    changeGiven: Number(s.change_given),
    cogsTotal: Number(s.cogs_total),
    notes: s.notes,
    completedAt: s.completed_at,
    createdAt: s.created_at,
    items: itemsRes.rows.map((i) => ({
      id: i.id,
      productId: i.product_id,
      productName: i.product_name_snapshot,
      sku: i.sku_snapshot,
      sellingUnit: i.selling_unit,
      quantity: Number(i.quantity),
      stockDeducted: Number(i.stock_deducted),
      unitPrice: Number(i.unit_price),
      unitCostSnapshot: Number(i.unit_cost_snapshot),
      lineDiscount: Number(i.line_discount),
      lineTotal: Number(i.line_total),
      lineCogs: Number(i.line_cogs),
    })),
    payments: paymentsRes.rows.map((p) => ({
      id: p.id,
      paymentMethod: p.payment_method,
      amount: Number(p.amount),
      referenceCode: p.reference_code,
      receivedByName: p.received_by_name,
      paidAt: p.paid_at,
    })),
  };
}

router.get('/', requirePermission('sales.view'), asyncHandler(async (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const from = typeof req.query.from === 'string' ? req.query.from.trim() : '';
  const to = typeof req.query.to === 'string' ? req.query.to.trim() : '';
  const limit = Math.min(200, Math.max(10, Number(req.query.limit ?? 80) || 80));

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (status) {
    params.push(status);
    conditions.push(`s.status = $${params.length}`);
  }
  if (search) {
    params.push(`%${search.toLowerCase()}%`);
    conditions.push(`(LOWER(s.receipt_number) LIKE $${params.length} OR LOWER(COALESCE(w.full_name, '')) LIKE $${params.length} OR LOWER(COALESCE(s.customer_name, '')) LIKE $${params.length})`);
  }
  if (from) {
    params.push(from);
    conditions.push(`s.created_at::date >= $${params.length}::date`);
  }
  if (to) {
    params.push(to);
    conditions.push(`s.created_at::date <= $${params.length}::date`);
  }

  params.push(limit);
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const result = await query(
    `SELECT s.*, u.full_name AS cashier_name, w.full_name AS waiter_name
     FROM sales s
     JOIN users u ON u.id = s.cashier_id
     LEFT JOIN waiters w ON w.id = s.waiter_id
     ${where}
     ORDER BY s.created_at DESC
     LIMIT $${params.length}`,
    params,
  );

  return sendOk(res, result.rows.map((s) => ({
    id: s.id,
    receiptNumber: s.receipt_number,
    cashierId: s.cashier_id,
    cashierName: s.cashier_name,
    shiftId: s.shift_id,
    waiterId: s.waiter_id,
    waiterName: s.waiter_name,
    customerName: s.customer_name,
    tableLabel: s.table_label,
    saleType: s.sale_type,
    status: s.status,
    subtotal: Number(s.subtotal),
    discountTotal: Number(s.discount_total),
    taxTotal: Number(s.tax_total),
    totalAmount: Number(s.total_amount),
    amountPaid: Number(s.amount_paid),
    changeGiven: Number(s.change_given),
    cogsTotal: Number(s.cogs_total),
    notes: s.notes,
    completedAt: s.completed_at,
    createdAt: s.created_at,
  })));
}));

router.get('/:id', requirePermission('sales.view'), asyncHandler(async (req, res) => {
  const detail = await fetchSaleDetail(req.params.id);
  return sendOk(res, detail);
}));

router.post('/', requirePermission('pos.sell'), asyncHandler(async (req, res) => {
  const data = createSaleSchema.parse(req.body);

  // Check duplicate submission before starting transaction
  const dupRes = await query<{ id: string }>('SELECT id FROM sales WHERE idempotency_key = $1 LIMIT 1', [data.idempotencyKey]);
  if (dupRes.rows[0]) {
    const existing = await fetchSaleDetail(dupRes.rows[0].id);
    return sendOk(res, existing, 200);
  }

  if (data.saleType === 'waiter_tab' && !emptyToNull(data.waiterId)) {
    throw new AppError(400, 'WAITER_REQUIRED', 'Select a waiter when opening a waiter accountability tab.');
  }

  if (data.discountValue > 0 && req.user!.role !== 'SUPER_ADMIN' && !req.user!.permissions.includes('pos.discount')) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to apply discounts.');
  }

  const saleId = await withTransaction(async (client) => {
    // Re-check active shift for cashier (optional or required? attach open shift if exists)
    const shiftRes = await client.query<{ id: string }>(
      `SELECT id FROM cashier_shifts WHERE cashier_id = $1 AND status = 'open' ORDER BY opened_at DESC LIMIT 1`,
      [req.user!.id],
    );
    const activeShiftId = shiftRes.rows[0]?.id ?? null;

    if (emptyToNull(data.waiterId)) {
      const waiterCheck = await client.query<{ id: string; is_active: boolean }>(
        'SELECT id, is_active FROM waiters WHERE id = $1',
        [data.waiterId],
      );
      if (!waiterCheck.rows[0] || !waiterCheck.rows[0].is_active) {
        throw new AppError(400, 'INVALID_WAITER', 'Selected waiter does not exist or is inactive.');
      }
    }

    // Load settings for receipt prefix & tax
    const [bizRes, rcptRes] = await Promise.all([
      client.query<{ tax_enabled: boolean; tax_rate_percent: string; prices_include_tax: boolean }>(
        'SELECT tax_enabled, tax_rate_percent, prices_include_tax FROM business_settings WHERE id = 1',
      ),
      client.query<{ receipt_prefix: string }>('SELECT receipt_prefix FROM business_receipt_settings WHERE id = 1'),
    ]);
    const taxEnabled = Boolean(bizRes.rows[0]?.tax_enabled);
    const taxRate = Number(bizRes.rows[0]?.tax_rate_percent ?? 0);
    const pricesIncludeTax = bizRes.rows[0]?.prices_include_tax ?? true;
    const prefix = rcptRes.rows[0]?.receipt_prefix || 'GI';

    // Lock products and compute authoritative prices, stock deductions, and COGS on the server
    interface ComputedLine {
      productId: string;
      name: string;
      sku: string | null;
      stockUnit: string;
      sellingUnit: string;
      quantity: number;
      stockDeducted: number;
      beforeStock: number;
      afterStock: number;
      unitPrice: number;
      unitCost: number;
      lineDiscount: number;
      lineTotal: number;
      lineCogs: number;
    }

    const lines: ComputedLine[] = [];
    let subtotal = 0;
    let cogsTotal = 0;
    const runningStock = new Map<string, number>();

    for (const item of data.items) {
      const pRes = await client.query<{
        id: string;
        name: string;
        sku: string | null;
        stock_unit: string;
        bottle_volume_ml: string | null;
        allow_shot_sales: boolean;
        shot_volume_ml: string | null;
        wastage_percent: string;
        saleable_shots_per_bottle: string | null;
        shot_selling_price: string | null;
        purchase_price: string;
        selling_price: string;
        current_stock: string;
        is_active: boolean;
      }>('SELECT * FROM products WHERE id = $1 FOR UPDATE', [item.productId]);

      const product = pRes.rows[0];
      if (!product || !product.is_active) {
        throw new AppError(400, 'PRODUCT_UNAVAILABLE', 'One of the products in the cart is unavailable or archived.');
      }

      const currentStock = runningStock.has(product.id)
        ? runningStock.get(product.id)!
        : Number(product.current_stock);

      let unitPrice = Number(product.selling_price);
      let unitCost = Number(product.purchase_price);
      let stockDeducted = item.quantity;

      if (item.sellingUnit === 'shot') {
        if (!product.allow_shot_sales || !product.bottle_volume_ml || !product.shot_volume_ml || product.shot_selling_price === null) {
          throw new AppError(400, 'SHOT_NOT_ENABLED', `${product.name} is not configured for shot sales.`);
        }
        const conv = calculateShotConversion(
          Number(product.bottle_volume_ml),
          Number(product.shot_volume_ml),
          Number(product.wastage_percent ?? 0),
          Number(product.purchase_price),
        );
        unitPrice = Number(product.shot_selling_price);
        unitCost = conv.costPerShot;
        stockDeducted = roundTo(item.quantity * conv.bottlesPerShot, 4);
      }

      if (currentStock < stockDeducted) {
        throw new AppError(
          400,
          'INSUFFICIENT_STOCK',
          `Insufficient stock for ${product.name}. Available: ${currentStock.toFixed(2)} ${product.stock_unit}, required: ${stockDeducted.toFixed(2)}.`,
        );
      }

      const afterStock = roundTo(currentStock - stockDeducted, 4);
      runningStock.set(product.id, afterStock);

      const grossLine = roundTo(unitPrice * item.quantity);
      const lineDiscount = Math.min(grossLine, roundTo(item.lineDiscount));
      const lineTotal = roundTo(grossLine - lineDiscount);
      const lineCogs = roundTo(unitCost * item.quantity);

      subtotal = roundTo(subtotal + lineTotal);
      cogsTotal = roundTo(cogsTotal + lineCogs);

      lines.push({
        productId: product.id,
        name: product.name,
        sku: product.sku,
        stockUnit: product.stock_unit,
        sellingUnit: item.sellingUnit,
        quantity: item.quantity,
        stockDeducted,
        beforeStock: currentStock,
        afterStock,
        unitPrice,
        unitCost,
        lineDiscount,
        lineTotal,
        lineCogs,
      });
    }

    let discountTotal = 0;
    if (data.discountValue > 0 && data.discountType) {
      discountTotal = data.discountType === 'percent'
        ? roundTo(subtotal * Math.min(100, data.discountValue) / 100)
        : Math.min(subtotal, roundTo(data.discountValue));
    }

    const afterDiscount = roundTo(Math.max(0, subtotal - discountTotal));
    let taxTotal = 0;
    let totalAmount = afterDiscount;
    if (taxEnabled && taxRate > 0) {
      if (pricesIncludeTax) {
        taxTotal = roundTo(afterDiscount - afterDiscount / (1 + taxRate / 100));
        totalAmount = afterDiscount;
      } else {
        taxTotal = roundTo(afterDiscount * (taxRate / 100));
        totalAmount = roundTo(afterDiscount + taxTotal);
      }
    }

    const totalTendered = roundTo(data.payments.reduce((acc, p) => acc + p.amount, 0));
    let status: 'completed' | 'awaiting_payment' | 'partial' = 'completed';
    let amountPaid = 0;
    let changeGiven = 0;

    if (data.saleType === 'direct') {
      if (data.payments.length === 0 || totalTendered < totalAmount - 0.01) {
        throw new AppError(400, 'INSUFFICIENT_PAYMENT', `Payment total (${totalTendered.toFixed(2)}) is less than the sale total (${totalAmount.toFixed(2)}).`);
      }
      amountPaid = totalAmount;
      changeGiven = roundTo(Math.max(0, totalTendered - totalAmount));
      status = 'completed';
    } else {
      // Waiter accountability tab: can start with 0 (awaiting payment) or partial deposit
      amountPaid = Math.min(totalAmount, totalTendered);
      changeGiven = roundTo(Math.max(0, totalTendered - totalAmount));
      if (amountPaid >= totalAmount - 0.01 && totalAmount > 0) status = 'completed';
      else if (amountPaid > 0) status = 'partial';
      else status = 'awaiting_payment';
    }

    const seqRes = await client.query<{ nextval: string }>(`SELECT nextval('receipt_number_seq')::text AS nextval`);
    const receiptNumber = `${prefix}-${seqRes.rows[0].nextval.padStart(6, '0')}`;

    const saleInsert = await client.query<{ id: string }>(
      `INSERT INTO sales (
        receipt_number, idempotency_key, cashier_id, shift_id, waiter_id, customer_name,
        table_label, sale_type, status, subtotal, discount_total, tax_total, total_amount,
        amount_paid, change_given, cogs_total, notes, completed_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
      RETURNING id`,
      [
        receiptNumber, data.idempotencyKey, req.user!.id, activeShiftId,
        emptyToNull(data.waiterId), emptyToNull(data.customerName), emptyToNull(data.tableLabel),
        data.saleType, status, subtotal, discountTotal, taxTotal, totalAmount,
        amountPaid, changeGiven, cogsTotal, emptyToNull(data.notes),
        status === 'completed' ? new Date().toISOString() : null,
      ],
    );
    const newSaleId = saleInsert.rows[0].id;

    // Insert items, deduct stock atomically, and log every movement
    for (const line of lines) {
      await client.query(
        `INSERT INTO sale_items (
          sale_id, product_id, product_name_snapshot, sku_snapshot, selling_unit,
          quantity, stock_deducted, unit_price, unit_cost_snapshot, line_discount, line_total, line_cogs
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          newSaleId, line.productId, line.name, line.sku, line.sellingUnit,
          line.quantity, line.stockDeducted, line.unitPrice, line.unitCost,
          line.lineDiscount, line.lineTotal, line.lineCogs,
        ],
      );

      await client.query('UPDATE products SET current_stock = $1 WHERE id = $2', [line.afterStock, line.productId]);

      const mvType = line.sellingUnit === 'shot' ? 'sale_shot' : line.sellingUnit === 'bottle' ? 'sale_bottle' : 'sale_unit';
      await client.query(
        `INSERT INTO stock_movements (
          product_id, movement_type, quantity_delta, quantity_before, quantity_after,
          selling_unit, serving_count, unit_cost, reference_type, reference_id, notes, performed_by
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'sale',$9,$10,$11)`,
        [
          line.productId, mvType, -line.stockDeducted, line.beforeStock, line.afterStock,
          line.sellingUnit, line.quantity, line.unitCost, newSaleId,
          `Sale ${receiptNumber} (${line.quantity} ${line.sellingUnit})`, req.user!.id,
        ],
      );
    }

    if (discountTotal > 0 && data.discountType) {
      await client.query(
        `INSERT INTO sale_discounts (sale_id, discount_type, discount_value, discount_amount, reason, applied_by)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [newSaleId, data.discountType, data.discountValue, discountTotal, emptyToNull(data.discountReason), req.user!.id],
      );
    }

    // Record payments & net off change from cash payment so shift drawer & reports stay accurate
    let remainingChange = changeGiven;
    let cashDelta = 0;
    let mpesaDelta = 0;
    let cardDelta = 0;

    for (const p of data.payments) {
      let appliedAmount = roundTo(p.amount);
      if (p.paymentMethod === 'cash' && remainingChange > 0) {
        const deduct = Math.min(appliedAmount, remainingChange);
        appliedAmount = roundTo(appliedAmount - deduct);
        remainingChange = roundTo(remainingChange - deduct);
      }
      if (appliedAmount <= 0) continue;

      await client.query(
        `INSERT INTO sale_payments (sale_id, payment_method, amount, reference_code, received_by, shift_id)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [newSaleId, p.paymentMethod, appliedAmount, emptyToNull(p.referenceCode), req.user!.id, activeShiftId],
      );

      await client.query(
        `INSERT INTO cash_movements (shift_id, direction, source_type, source_id, payment_method, amount, description, recorded_by)
         VALUES ($1,'in','sale',$2,$3,$4,$5,$6)`,
        [activeShiftId, newSaleId, p.paymentMethod, appliedAmount, `Sale ${receiptNumber}`, req.user!.id],
      );

      await client.query(
        `INSERT INTO financial_records (record_type, source_type, source_id, payment_method, amount, description, recorded_by)
         VALUES ('revenue','sale',$1,$2,$3,$4,$5)
         ON CONFLICT (source_type, source_id, record_type, payment_method)
         DO UPDATE SET amount = financial_records.amount + EXCLUDED.amount`,
        [newSaleId, p.paymentMethod, appliedAmount, `Receipt ${receiptNumber}`, req.user!.id],
      );

      if (p.paymentMethod === 'cash') cashDelta = roundTo(cashDelta + appliedAmount);
      if (p.paymentMethod === 'mpesa') mpesaDelta = roundTo(mpesaDelta + appliedAmount);
      if (p.paymentMethod === 'card') cardDelta = roundTo(cardDelta + appliedAmount);
    }

    if (activeShiftId && (cashDelta > 0 || mpesaDelta > 0 || cardDelta > 0)) {
      await client.query(
        `UPDATE cashier_shifts SET
           total_cash_sales = total_cash_sales + $1,
           total_mpesa_sales = total_mpesa_sales + $2,
           total_card_sales = total_card_sales + $3,
           expected_cash = expected_cash + $1
         WHERE id = $4`,
        [cashDelta, mpesaDelta, cardDelta, activeShiftId],
      );
    }

    // Create waiter accountability tab if waiter_tab
    if (data.saleType === 'waiter_tab' && emptyToNull(data.waiterId)) {
      const outstanding = roundTo(Math.max(0, totalAmount - amountPaid));
      const tabStatus = outstanding <= 0.01 ? 'settled' : amountPaid > 0 ? 'partial' : 'open';
      const tabRes = await client.query<{ id: string }>(
        `INSERT INTO waiter_tabs (
          waiter_id, sale_id, table_label, total_amount, settled_amount, outstanding_amount, status, opened_by, settled_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [
          data.waiterId, newSaleId, emptyToNull(data.tableLabel),
          totalAmount, amountPaid, outstanding, tabStatus, req.user!.id,
          tabStatus === 'settled' ? new Date().toISOString() : null,
        ],
      );
      const tabId = tabRes.rows[0].id;
      for (const line of lines) {
        await client.query(
          `INSERT INTO waiter_tab_items (tab_id, product_id, product_name_snapshot, selling_unit, quantity, unit_price, line_total)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [tabId, line.productId, line.name, line.sellingUnit, line.quantity, line.unitPrice, line.lineTotal],
        );
      }
    }

    await recordAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      action: data.saleType === 'waiter_tab' ? 'sale.waiter_tab_opened' : 'sale.completed',
      entityType: 'sales',
      entityId: newSaleId,
      ipAddress: getClientIp(req),
      metadata: { receiptNumber, totalAmount, amountPaid, status, itemCount: lines.length },
    }, client);

    return newSaleId;
  });

  const detail = await fetchSaleDetail(saleId);
  return sendOk(res, detail, 201);
}));

router.post('/:id/void', requirePermission('sales.void'), asyncHandler(async (req, res) => {
  const data = voidSaleSchema.parse(req.body);
  await withTransaction(async (client) => {
    const sRes = await client.query<{ id: string; status: string; receipt_number: string }>(
      'SELECT id, status, receipt_number FROM sales WHERE id = $1 FOR UPDATE',
      [req.params.id],
    );
    const sale = sRes.rows[0];
    if (!sale) throw new AppError(404, 'SALE_NOT_FOUND', 'Sale not found.');
    if (sale.status === 'voided') throw new AppError(409, 'ALREADY_VOIDED', 'Sale has already been voided.');

    await client.query('UPDATE sales SET status = $1 WHERE id = $2', ['voided', sale.id]);
    await client.query('UPDATE waiter_tabs SET status = $1, outstanding_amount = 0 WHERE sale_id = $2', ['voided', sale.id]);
    await client.query(
      `INSERT INTO sale_voids (sale_id, reason, restock_items, voided_by) VALUES ($1,$2,$3,$4)`,
      [sale.id, data.reason, data.restockItems, req.user!.id],
    );

    if (data.restockItems) {
      const itemsRes = await client.query<{ product_id: string; stock_deducted: string; selling_unit: string; unit_cost_snapshot: string }>(
        'SELECT product_id, stock_deducted, selling_unit, unit_cost_snapshot FROM sale_items WHERE sale_id = $1',
        [sale.id],
      );
      for (const item of itemsRes.rows) {
        const pRes = await client.query<{ current_stock: string }>('SELECT current_stock FROM products WHERE id = $1 FOR UPDATE', [item.product_id]);
        const before = Number(pRes.rows[0]?.current_stock ?? 0);
        const restore = Number(item.stock_deducted);
        const after = roundTo(before + restore, 4);
        await client.query('UPDATE products SET current_stock = $1 WHERE id = $2', [after, item.product_id]);
        await client.query(
          `INSERT INTO stock_movements (product_id, movement_type, quantity_delta, quantity_before, quantity_after, selling_unit, unit_cost, reference_type, reference_id, notes, performed_by)
           VALUES ($1,'void',$2,$3,$4,$5,$6,'sale_void',$7,$8,$9)`,
          [item.product_id, restore, before, after, item.selling_unit, Number(item.unit_cost_snapshot), sale.id, `Void ${sale.receipt_number}: ${data.reason}`, req.user!.id],
        );
      }
    }

    await recordAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      action: 'sale.voided',
      entityType: 'sales',
      entityId: sale.id,
      ipAddress: getClientIp(req),
      metadata: { receiptNumber: sale.receipt_number, reason: data.reason, restockItems: data.restockItems },
    }, client);
  });

  const detail = await fetchSaleDetail(req.params.id);
  return sendOk(res, detail);
}));

router.post('/:id/refund', requirePermission('sales.refund'), asyncHandler(async (req, res) => {
  const data = refundSaleSchema.parse(req.body);
  await withTransaction(async (client) => {
    const sRes = await client.query<{ id: string; status: string; receipt_number: string; amount_paid: string; shift_id: string | null }>(
      'SELECT id, status, receipt_number, amount_paid, shift_id FROM sales WHERE id = $1 FOR UPDATE',
      [req.params.id],
    );
    const sale = sRes.rows[0];
    if (!sale) throw new AppError(404, 'SALE_NOT_FOUND', 'Sale not found.');
    if (sale.status === 'voided' || sale.status === 'refunded') {
      throw new AppError(409, 'CANNOT_REFUND', `Cannot refund a sale with status ${sale.status}.`);
    }
    if (data.refundAmount > Number(sale.amount_paid) + 0.01) {
      throw new AppError(400, 'REFUND_EXCEEDS_PAID', 'Refund amount exceeds the amount paid.');
    }

    const shiftRes = await client.query<{ id: string }>(
      `SELECT id FROM cashier_shifts WHERE cashier_id = $1 AND status = 'open' ORDER BY opened_at DESC LIMIT 1`,
      [req.user!.id],
    );
    const activeShiftId = shiftRes.rows[0]?.id ?? sale.shift_id;

    const refundRes = await client.query<{ id: string }>(
      `INSERT INTO sale_refunds (sale_id, refund_amount, payment_method, reason, restock_items, reference_code, refunded_by, shift_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [sale.id, data.refundAmount, data.paymentMethod, data.reason, data.restockItems, emptyToNull(data.referenceCode), req.user!.id, activeShiftId],
    );

    await client.query('UPDATE sales SET status = $1 WHERE id = $2', ['refunded', sale.id]);

    await client.query(
      `INSERT INTO cash_movements (shift_id, direction, source_type, source_id, payment_method, amount, description, recorded_by)
       VALUES ($1,'out','refund',$2,$3,$4,$5,$6)`,
      [activeShiftId, refundRes.rows[0].id, data.paymentMethod, data.refundAmount, `Refund ${sale.receipt_number}`, req.user!.id],
    );

    await client.query(
      `INSERT INTO financial_records (record_type, source_type, source_id, payment_method, amount, description, recorded_by)
       VALUES ('refund','sale_refund',$1,$2,$3,$4,$5)`,
      [refundRes.rows[0].id, data.paymentMethod, -data.refundAmount, `Refund ${sale.receipt_number}`, req.user!.id],
    );

    if (activeShiftId && data.paymentMethod === 'cash') {
      await client.query(
        'UPDATE cashier_shifts SET expected_cash = expected_cash - $1 WHERE id = $2',
        [data.refundAmount, activeShiftId],
      );
    }

    if (data.restockItems) {
      const itemsRes = await client.query<{ product_id: string; stock_deducted: string; selling_unit: string; unit_cost_snapshot: string }>(
        'SELECT product_id, stock_deducted, selling_unit, unit_cost_snapshot FROM sale_items WHERE sale_id = $1',
        [sale.id],
      );
      for (const item of itemsRes.rows) {
        const pRes = await client.query<{ current_stock: string }>('SELECT current_stock FROM products WHERE id = $1 FOR UPDATE', [item.product_id]);
        const before = Number(pRes.rows[0]?.current_stock ?? 0);
        const restore = Number(item.stock_deducted);
        const after = roundTo(before + restore, 4);
        await client.query('UPDATE products SET current_stock = $1 WHERE id = $2', [after, item.product_id]);
        await client.query(
          `INSERT INTO stock_movements (product_id, movement_type, quantity_delta, quantity_before, quantity_after, selling_unit, unit_cost, reference_type, reference_id, notes, performed_by)
           VALUES ($1,'refund',$2,$3,$4,$5,$6,'sale_refund',$7,$8,$9)`,
          [item.product_id, restore, before, after, item.selling_unit, Number(item.unit_cost_snapshot), refundRes.rows[0].id, `Refund ${sale.receipt_number}`, req.user!.id],
        );
      }
    }

    await recordAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      action: 'sale.refunded',
      entityType: 'sales',
      entityId: sale.id,
      ipAddress: getClientIp(req),
      metadata: { receiptNumber: sale.receipt_number, refundAmount: data.refundAmount, reason: data.reason },
    }, client);
  });

  const detail = await fetchSaleDetail(req.params.id);
  return sendOk(res, detail);
}));

export default router;
