import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../config/database.ts';
import { productSchema } from '../../shared/schemas/index.ts';
import { calculateShotConversion } from '../../shared/constants/index.ts';
import { requireAuth, requirePermission } from '../middleware/auth.ts';
import { AppError, asyncHandler, sendOk, emptyToNull, getClientIp } from '../utils/errors.ts';
import { recordAuditLog } from '../services/audit.service.ts';

const router = Router();
router.use(['/products', '/categories', '/brands', '/suppliers'], requireAuth);

const categorySchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).optional().nullable(),
  sortOrder: z.coerce.number().int().default(0),
  isActive: z.boolean().default(true),
});

const brandSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).optional().nullable(),
  isActive: z.boolean().default(true),
});

const supplierSchema = z.object({
  name: z.string().trim().min(2).max(160),
  contactPerson: z.string().trim().max(120).optional().nullable(),
  phone: z.string().trim().max(40).optional().nullable(),
  email: z.string().trim().email().optional().nullable().or(z.literal('')),
  address: z.string().trim().max(300).optional().nullable(),
  paymentTerms: z.string().trim().max(80).optional().nullable(),
  isActive: z.boolean().default(true),
});

function slugify(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'category';
}

function mapProduct(r: Record<string, unknown>) {
  return {
    id: r.id,
    name: r.name,
    categoryId: r.category_id,
    categoryName: r.category_name ?? null,
    brandId: r.brand_id,
    brandName: r.brand_name ?? null,
    sku: r.sku,
    barcode: r.barcode,
    description: r.description,
    stockUnit: r.stock_unit,
    bottleSizeLabel: r.bottle_size_label,
    bottleVolumeMl: r.bottle_volume_ml !== null ? Number(r.bottle_volume_ml) : null,
    allowShotSales: Boolean(r.allow_shot_sales),
    shotVolumeMl: r.shot_volume_ml !== null ? Number(r.shot_volume_ml) : null,
    wastagePercent: Number(r.wastage_percent ?? 0),
    saleableShotsPerBottle: r.saleable_shots_per_bottle !== null ? Number(r.saleable_shots_per_bottle) : null,
    shotSellingPrice: r.shot_selling_price !== null ? Number(r.shot_selling_price) : null,
    purchasePrice: Number(r.purchase_price),
    sellingPrice: Number(r.selling_price),
    currentStock: Number(r.current_stock),
    reorderLevel: Number(r.reorder_level),
    imageUrl: r.image_url,
    isActive: Boolean(r.is_active),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

// --- Products ---
router.get('/products', asyncHandler(async (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const categoryId = typeof req.query.categoryId === 'string' ? req.query.categoryId.trim() : '';
  const activeOnly = req.query.activeOnly === 'true';
  const lowStockOnly = req.query.lowStockOnly === 'true';

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (search) {
    params.push(`%${search.toLowerCase()}%`);
    conditions.push(`(LOWER(p.name) LIKE $${params.length} OR LOWER(COALESCE(p.sku, '')) LIKE $${params.length} OR LOWER(COALESCE(p.barcode, '')) LIKE $${params.length})`);
  }
  if (categoryId) {
    params.push(categoryId);
    conditions.push(`p.category_id = $${params.length}`);
  }
  if (activeOnly) {
    conditions.push('p.is_active = TRUE');
  }
  if (lowStockOnly) {
    conditions.push('p.is_active = TRUE AND p.current_stock <= p.reorder_level');
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const result = await query(
    `SELECT p.*, c.name AS category_name, b.name AS brand_name
     FROM products p
     LEFT JOIN product_categories c ON c.id = p.category_id
     LEFT JOIN product_brands b ON b.id = p.brand_id
     ${where}
     ORDER BY p.is_active DESC, p.name ASC`,
    params,
  );
  return sendOk(res, result.rows.map(mapProduct));
}));

router.get('/products/:id', asyncHandler(async (req, res) => {
  const result = await query(
    `SELECT p.*, c.name AS category_name, b.name AS brand_name
     FROM products p
     LEFT JOIN product_categories c ON c.id = p.category_id
     LEFT JOIN product_brands b ON b.id = p.brand_id
     WHERE p.id = $1`,
    [req.params.id],
  );
  if (!result.rows[0]) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
  return sendOk(res, mapProduct(result.rows[0]));
}));

router.post('/products', requirePermission('inventory.manage'), asyncHandler(async (req, res) => {
  const data = productSchema.parse(req.body);
  const saleableShots = data.allowShotSales && data.bottleVolumeMl && data.shotVolumeMl
    ? calculateShotConversion(data.bottleVolumeMl, data.shotVolumeMl, data.wastagePercent, data.purchasePrice).saleableShots
    : null;

  const created = await withTransaction(async (client) => {
    const insertRes = await client.query(
      `INSERT INTO products (
        name, category_id, brand_id, sku, barcode, description, stock_unit,
        bottle_size_label, bottle_volume_ml, allow_shot_sales, shot_volume_ml,
        wastage_percent, saleable_shots_per_bottle, shot_selling_price,
        purchase_price, selling_price, current_stock, reorder_level, image_url, is_active, created_by
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21
      ) RETURNING *`,
      [
        data.name,
        emptyToNull(data.categoryId),
        emptyToNull(data.brandId),
        emptyToNull(data.sku),
        emptyToNull(data.barcode),
        emptyToNull(data.description),
        data.stockUnit,
        emptyToNull(data.bottleSizeLabel),
        data.bottleVolumeMl ?? null,
        data.allowShotSales,
        data.allowShotSales ? data.shotVolumeMl ?? null : null,
        data.wastagePercent,
        saleableShots,
        data.allowShotSales ? data.shotSellingPrice ?? null : null,
        data.purchasePrice,
        data.sellingPrice,
        data.initialStock,
        data.reorderLevel,
        emptyToNull(data.imageUrl),
        data.isActive,
        req.user!.id,
      ],
    );
    const product = insertRes.rows[0];

    if (data.initialStock > 0) {
      await client.query(
        `INSERT INTO stock_movements (
          product_id, movement_type, quantity_delta, quantity_before, quantity_after,
          selling_unit, unit_cost, reference_type, reference_id, notes, performed_by
        ) VALUES ($1, 'receive', $2, 0, $2, $3, $4, 'opening_balance', $1, 'Initial stock on product creation', $5)`,
        [product.id, data.initialStock, data.stockUnit, data.purchasePrice, req.user!.id],
      );
    }

    await recordAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      action: 'product.created',
      entityType: 'products',
      entityId: product.id,
      ipAddress: getClientIp(req),
      metadata: { name: data.name, initialStock: data.initialStock, allowShotSales: data.allowShotSales },
    }, client);

    return product;
  });

  return sendOk(res, mapProduct(created), 201);
}));

router.put('/products/:id', requirePermission('inventory.manage'), asyncHandler(async (req, res) => {
  const data = productSchema.omit({ initialStock: true }).parse(req.body);
  const saleableShots = data.allowShotSales && data.bottleVolumeMl && data.shotVolumeMl
    ? calculateShotConversion(data.bottleVolumeMl, data.shotVolumeMl, data.wastagePercent, data.purchasePrice).saleableShots
    : null;

  const updated = await withTransaction(async (client) => {
    const resUpdate = await client.query(
      `UPDATE products SET
        name = $1, category_id = $2, brand_id = $3, sku = $4, barcode = $5, description = $6,
        stock_unit = $7, bottle_size_label = $8, bottle_volume_ml = $9, allow_shot_sales = $10,
        shot_volume_ml = $11, wastage_percent = $12, saleable_shots_per_bottle = $13,
        shot_selling_price = $14, purchase_price = $15, selling_price = $16,
        reorder_level = $17, image_url = $18, is_active = $19
       WHERE id = $20
       RETURNING *`,
      [
        data.name,
        emptyToNull(data.categoryId),
        emptyToNull(data.brandId),
        emptyToNull(data.sku),
        emptyToNull(data.barcode),
        emptyToNull(data.description),
        data.stockUnit,
        emptyToNull(data.bottleSizeLabel),
        data.bottleVolumeMl ?? null,
        data.allowShotSales,
        data.allowShotSales ? data.shotVolumeMl ?? null : null,
        data.wastagePercent,
        saleableShots,
        data.allowShotSales ? data.shotSellingPrice ?? null : null,
        data.purchasePrice,
        data.sellingPrice,
        data.reorderLevel,
        emptyToNull(data.imageUrl),
        data.isActive,
        req.params.id,
      ],
    );
    if (!resUpdate.rows[0]) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');

    await recordAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      action: 'product.updated',
      entityType: 'products',
      entityId: req.params.id,
      ipAddress: getClientIp(req),
      metadata: { name: data.name, sellingPrice: data.sellingPrice, purchasePrice: data.purchasePrice },
    }, client);

    return resUpdate.rows[0];
  });

  return sendOk(res, mapProduct(updated));
}));

router.delete('/products/:id', requirePermission('inventory.manage'), asyncHandler(async (req, res) => {
  const result = await query(
    `UPDATE products SET is_active = FALSE WHERE id = $1 RETURNING id, name`,
    [req.params.id],
  );
  if (!result.rows[0]) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
  await recordAuditLog({
    userId: req.user!.id,
    userEmail: req.user!.email,
    action: 'product.archived',
    entityType: 'products',
    entityId: req.params.id,
    ipAddress: getClientIp(req),
    metadata: { name: result.rows[0].name },
  });
  return sendOk(res, { archived: true, id: req.params.id });
}));

// Bulk CSV import for products
router.post('/products/import', requirePermission('inventory.manage'), asyncHandler(async (req, res) => {
  const schema = z.object({
    rows: z.array(productSchema).min(1).max(500),
  });
  const { rows } = schema.parse(req.body);

  const summary = await withTransaction(async (client) => {
    let imported = 0;
    const errors: Array<{ row: number; name: string; error: string }> = [];

    for (let i = 0; i < rows.length; i++) {
      const data = rows[i];
      try {
        const saleableShots = data.allowShotSales && data.bottleVolumeMl && data.shotVolumeMl
          ? calculateShotConversion(data.bottleVolumeMl, data.shotVolumeMl, data.wastagePercent, data.purchasePrice).saleableShots
          : null;

        const ins = await client.query(
          `INSERT INTO products (
            name, category_id, brand_id, sku, barcode, stock_unit, bottle_size_label,
            bottle_volume_ml, allow_shot_sales, shot_volume_ml, wastage_percent,
            saleable_shots_per_bottle, shot_selling_price, purchase_price, selling_price,
            current_stock, reorder_level, is_active, created_by
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
          RETURNING id`,
          [
            data.name, emptyToNull(data.categoryId), emptyToNull(data.brandId),
            emptyToNull(data.sku), emptyToNull(data.barcode), data.stockUnit,
            emptyToNull(data.bottleSizeLabel), data.bottleVolumeMl ?? null,
            data.allowShotSales, data.allowShotSales ? data.shotVolumeMl ?? null : null,
            data.wastagePercent, saleableShots,
            data.allowShotSales ? data.shotSellingPrice ?? null : null,
            data.purchasePrice, data.sellingPrice, data.initialStock, data.reorderLevel,
            data.isActive, req.user!.id,
          ],
        );
        if (data.initialStock > 0) {
          await client.query(
            `INSERT INTO stock_movements (product_id, movement_type, quantity_delta, quantity_before, quantity_after, selling_unit, unit_cost, reference_type, reference_id, notes, performed_by)
             VALUES ($1, 'receive', $2, 0, $2, $3, $4, 'csv_import', $1, 'Opening balance from CSV import', $5)`,
            [ins.rows[0].id, data.initialStock, data.stockUnit, data.purchasePrice, req.user!.id],
          );
        }
        imported++;
      } catch (err) {
        errors.push({ row: i + 1, name: data.name, error: err instanceof Error ? err.message : 'Failed' });
      }
    }

    await recordAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      action: 'product.csv_imported',
      entityType: 'products',
      ipAddress: getClientIp(req),
      metadata: { imported, failed: errors.length },
    }, client);

    return { imported, failed: errors.length, errors };
  });

  return sendOk(res, summary, 201);
}));

// --- Categories ---
router.get('/categories', asyncHandler(async (_req, res) => {
  const result = await query(
    `SELECT c.*, COUNT(p.id)::int AS product_count
     FROM product_categories c
     LEFT JOIN products p ON p.category_id = c.id AND p.is_active = TRUE
     GROUP BY c.id
     ORDER BY c.sort_order ASC, c.name ASC`,
  );
  return sendOk(res, result.rows.map((r) => ({
    id: r.id,
    name: r.name,
    slug: r.slug,
    description: r.description,
    sortOrder: r.sort_order,
    isActive: r.is_active,
    productCount: r.product_count,
  })));
}));

router.post('/categories', requirePermission('inventory.manage'), asyncHandler(async (req, res) => {
  const data = categorySchema.parse(req.body);
  const resIns = await query(
    `INSERT INTO product_categories (name, slug, description, sort_order, is_active)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [data.name, slugify(data.name), emptyToNull(data.description), data.sortOrder, data.isActive],
  );
  return sendOk(res, resIns.rows[0], 201);
}));

router.delete('/categories/:id', requirePermission('inventory.manage'), asyncHandler(async (req, res) => {
  await query('UPDATE product_categories SET is_active = FALSE WHERE id = $1', [req.params.id]);
  return sendOk(res, { archived: true });
}));

// --- Brands ---
router.get('/brands', asyncHandler(async (_req, res) => {
  const result = await query('SELECT * FROM product_brands ORDER BY name ASC');
  return sendOk(res, result.rows.map((r) => ({
    id: r.id, name: r.name, description: r.description, isActive: r.is_active,
  })));
}));

router.post('/brands', requirePermission('inventory.manage'), asyncHandler(async (req, res) => {
  const data = brandSchema.parse(req.body);
  const resIns = await query(
    `INSERT INTO product_brands (name, description, is_active) VALUES ($1, $2, $3) RETURNING *`,
    [data.name, emptyToNull(data.description), data.isActive],
  );
  return sendOk(res, resIns.rows[0], 201);
}));

// --- Suppliers ---
router.get('/suppliers', asyncHandler(async (_req, res) => {
  const result = await query('SELECT * FROM suppliers ORDER BY is_active DESC, name ASC');
  return sendOk(res, result.rows.map((r) => ({
    id: r.id,
    name: r.name,
    contactPerson: r.contact_person,
    phone: r.phone,
    email: r.email,
    address: r.address,
    paymentTerms: r.payment_terms,
    isActive: r.is_active,
  })));
}));

router.post('/suppliers', requirePermission('inventory.manage'), asyncHandler(async (req, res) => {
  const data = supplierSchema.parse(req.body);
  const resIns = await query(
    `INSERT INTO suppliers (name, contact_person, phone, email, address, payment_terms, is_active)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [
      data.name, emptyToNull(data.contactPerson), emptyToNull(data.phone),
      emptyToNull(data.email), emptyToNull(data.address), emptyToNull(data.paymentTerms), data.isActive,
    ],
  );
  return sendOk(res, resIns.rows[0], 201);
}));

export default router;
