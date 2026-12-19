import { Router } from 'express';
import { query, withTransaction } from '../config/database.ts';
import { receiveStockSchema, adjustStockSchema } from '../../shared/schemas/index.ts';
import { requireAuth, requirePermission } from '../middleware/auth.ts';
import { AppError, asyncHandler, sendOk, emptyToNull, getClientIp } from '../utils/errors.ts';
import { recordAuditLog } from '../services/audit.service.ts';
import { roundTo } from '../../shared/constants/index.ts';

const router = Router();
router.use(requireAuth);

router.get('/', requirePermission('inventory.view'), asyncHandler(async (_req, res) => {
  const summaryRes = await query<{
    total_products: string;
    active_products: string;
    low_stock_count: string;
    out_of_stock_count: string;
    cost_valuation: string;
    retail_valuation: string;
  }>(
    `SELECT
       COUNT(*)::text AS total_products,
       COUNT(*) FILTER (WHERE is_active = TRUE)::text AS active_products,
       COUNT(*) FILTER (WHERE is_active = TRUE AND current_stock > 0 AND current_stock <= reorder_level)::text AS low_stock_count,
       COUNT(*) FILTER (WHERE is_active = TRUE AND current_stock <= 0)::text AS out_of_stock_count,
       COALESCE(SUM(CASE WHEN is_active = TRUE THEN current_stock * purchase_price ELSE 0 END), 0)::text AS cost_valuation,
       COALESCE(SUM(CASE WHEN is_active = TRUE THEN current_stock * selling_price ELSE 0 END), 0)::text AS retail_valuation
     FROM products`,
  );
  const s = summaryRes.rows[0];
  return sendOk(res, {
    totalProducts: Number(s?.total_products ?? 0),
    activeProducts: Number(s?.active_products ?? 0),
    lowStockCount: Number(s?.low_stock_count ?? 0),
    outOfStockCount: Number(s?.out_of_stock_count ?? 0),
    costValuation: roundTo(Number(s?.cost_valuation ?? 0)),
    retailValuation: roundTo(Number(s?.retail_valuation ?? 0)),
    potentialGrossMargin: roundTo(Number(s?.retail_valuation ?? 0) - Number(s?.cost_valuation ?? 0)),
  });
}));

router.post('/receive', requirePermission('inventory.receive'), asyncHandler(async (req, res) => {
  const data = receiveStockSchema.parse(req.body);

  const result = await withTransaction(async (client) => {
    const totalCost = roundTo(data.items.reduce((acc, item) => acc + item.quantity * item.unitCost, 0));

    const purchaseRes = await client.query<{ id: string }>(
      `INSERT INTO stock_purchase_records (
        reference_number, supplier_id, invoice_number, purchase_date, total_cost, payment_status, notes, received_by
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [
        data.referenceNumber,
        emptyToNull(data.supplierId),
        emptyToNull(data.invoiceNumber),
        data.purchaseDate,
        totalCost,
        data.paymentStatus,
        emptyToNull(data.notes),
        req.user!.id,
      ],
    );
    const purchaseId = purchaseRes.rows[0].id;

    for (const item of data.items) {
      const prodRes = await client.query<{
        id: string;
        name: string;
        current_stock: string;
        stock_unit: string;
        purchase_price: string;
      }>('SELECT id, name, current_stock, stock_unit, purchase_price FROM products WHERE id = $1 FOR UPDATE', [item.productId]);
      const product = prodRes.rows[0];
      if (!product) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'One of the products to receive does not exist.');

      const before = Number(product.current_stock);
      const after = roundTo(before + item.quantity, 4);

      await client.query(
        `UPDATE products SET current_stock = $1, purchase_price = $2 WHERE id = $3`,
        [after, item.unitCost, product.id],
      );

      await client.query(
        `INSERT INTO stock_batches (
          product_id, purchase_record_id, supplier_id, batch_code, quantity_received, quantity_remaining, unit_cost, received_date, expiry_date
        ) VALUES ($1,$2,$3,$4,$5,$5,$6,$7,$8)`,
        [
          product.id,
          purchaseId,
          emptyToNull(data.supplierId),
          emptyToNull(item.batchCode) || `${data.referenceNumber}-${product.id.slice(0, 4)}`,
          item.quantity,
          item.unitCost,
          data.purchaseDate,
          emptyToNull(item.expiryDate),
        ],
      );

      await client.query(
        `INSERT INTO stock_movements (
          product_id, movement_type, quantity_delta, quantity_before, quantity_after,
          selling_unit, unit_cost, reference_type, reference_id, notes, performed_by
        ) VALUES ($1, 'receive', $2, $3, $4, $5, $6, 'stock_purchase', $7, $8, $9)`,
        [
          product.id, item.quantity, before, after, product.stock_unit, item.unitCost,
          purchaseId, `Received ref ${data.referenceNumber}`, req.user!.id,
        ],
      );
    }

    await recordAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      action: 'inventory.received',
      entityType: 'stock_purchase_records',
      entityId: purchaseId,
      ipAddress: getClientIp(req),
      metadata: { referenceNumber: data.referenceNumber, itemCount: data.items.length, totalCost },
    }, client);

    return { purchaseId, referenceNumber: data.referenceNumber, totalCost, itemCount: data.items.length };
  });

  return sendOk(res, result, 201);
}));

router.post('/adjust', requirePermission('inventory.adjust'), asyncHandler(async (req, res) => {
  const data = adjustStockSchema.parse(req.body);

  const result = await withTransaction(async (client) => {
    const prodRes = await client.query<{
      id: string;
      name: string;
      current_stock: string;
      stock_unit: string;
      purchase_price: string;
    }>('SELECT id, name, current_stock, stock_unit, purchase_price FROM products WHERE id = $1 FOR UPDATE', [data.productId]);
    const product = prodRes.rows[0];
    if (!product) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');

    const before = Number(product.current_stock);
    const after = roundTo(before + data.quantityDelta, 4);
    if (after < 0) {
      throw new AppError(400, 'INSUFFICIENT_STOCK', `Adjustment would result in negative stock (${after}). Current stock is ${before}.`);
    }

    await client.query('UPDATE products SET current_stock = $1 WHERE id = $2', [after, product.id]);

    const adjRes = await client.query<{ id: string }>(
      `INSERT INTO stock_adjustments (product_id, adjustment_type, quantity_delta, previous_stock, new_stock, reason, adjusted_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [product.id, data.adjustmentType, data.quantityDelta, before, after, data.reason, req.user!.id],
    );

    const movementType = ['wastage', 'breakage', 'spillage', 'expired'].includes(data.adjustmentType)
      ? 'wastage'
      : 'adjustment';

    await client.query(
      `INSERT INTO stock_movements (
        product_id, movement_type, quantity_delta, quantity_before, quantity_after,
        selling_unit, unit_cost, reference_type, reference_id, notes, performed_by
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,'stock_adjustment',$8,$9,$10)`,
      [
        product.id, movementType, data.quantityDelta, before, after,
        product.stock_unit, Number(product.purchase_price), adjRes.rows[0].id,
        `${data.adjustmentType}: ${data.reason}`, req.user!.id,
      ],
    );

    await recordAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      action: 'inventory.adjusted',
      entityType: 'products',
      entityId: product.id,
      ipAddress: getClientIp(req),
      metadata: { adjustmentType: data.adjustmentType, delta: data.quantityDelta, before, after, reason: data.reason },
    }, client);

    return { productId: product.id, previousStock: before, newStock: after, adjustmentId: adjRes.rows[0].id };
  });

  return sendOk(res, result, 201);
}));

router.get('/movements', requirePermission('inventory.view'), asyncHandler(async (req, res) => {
  const productId = typeof req.query.productId === 'string' ? req.query.productId.trim() : '';
  const limit = Math.min(200, Math.max(10, Number(req.query.limit ?? 80) || 80));

  const params: unknown[] = [];
  let where = '';
  if (productId) {
    params.push(productId);
    where = 'WHERE m.product_id = $1';
  }
  params.push(limit);

  const result = await query(
    `SELECT m.*, p.name AS product_name, u.full_name AS performed_by_name
     FROM stock_movements m
     JOIN products p ON p.id = m.product_id
     LEFT JOIN users u ON u.id = m.performed_by
     ${where}
     ORDER BY m.created_at DESC
     LIMIT $${params.length}`,
    params,
  );

  return sendOk(res, result.rows.map((r) => ({
    id: r.id,
    productId: r.product_id,
    productName: r.product_name,
    movementType: r.movement_type,
    quantityDelta: Number(r.quantity_delta),
    quantityBefore: Number(r.quantity_before),
    quantityAfter: Number(r.quantity_after),
    sellingUnit: r.selling_unit,
    servingCount: r.serving_count !== null ? Number(r.serving_count) : null,
    unitCost: r.unit_cost !== null ? Number(r.unit_cost) : null,
    referenceType: r.reference_type,
    referenceId: r.reference_id,
    notes: r.notes,
    performedByName: r.performed_by_name,
    createdAt: r.created_at,
  })));
}));

export default router;
