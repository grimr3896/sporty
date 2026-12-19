import { Router } from 'express';
import { query } from '../config/database.ts';
import { roundTo } from '../../shared/constants/index.ts';
import { requireAuth, requirePermission } from '../middleware/auth.ts';
import { asyncHandler, sendOk } from '../utils/errors.ts';

const router = Router();
router.use(requireAuth);

function resolveRange(reqQuery: Record<string, unknown>) {
  const from = typeof reqQuery.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(reqQuery.from)
    ? reqQuery.from
    : new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
  const to = typeof reqQuery.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(reqQuery.to)
    ? reqQuery.to
    : new Date().toISOString().slice(0, 10);
  return { from, to };
}

router.get('/dashboard', requirePermission('reports.dashboard'), asyncHandler(async (_req, res) => {
  const [
    todayRes,
    totalsRes,
    payRes,
    expRes,
    lowStockRes,
    waiterBalRes,
    shiftsRes,
    seriesRes,
    bestRes,
    catRes,
    itemsSoldRes,
  ] = await Promise.all([
    query<{ cnt: string; rev: string }>(
      `SELECT COUNT(*)::text AS cnt, COALESCE(SUM(total_amount), 0)::text AS rev
       FROM sales WHERE status NOT IN ('voided', 'refunded') AND created_at::date = CURRENT_DATE`,
    ),
    query<{ rev: string; cogs: string }>(
      `SELECT COALESCE(SUM(total_amount), 0)::text AS rev, COALESCE(SUM(cogs_total), 0)::text AS cogs
       FROM sales WHERE status NOT IN ('voided', 'refunded')`,
    ),
    query<{ payment_method: string; total: string }>(
      `SELECT sp.payment_method, COALESCE(SUM(sp.amount), 0)::text AS total
       FROM sale_payments sp
       JOIN sales s ON s.id = sp.sale_id
       WHERE s.status NOT IN ('voided', 'refunded')
       GROUP BY sp.payment_method`,
    ),
    query<{ total: string }>(`SELECT COALESCE(SUM(amount), 0)::text AS total FROM expenses`),
    query<{ id: string; name: string; current_stock: string; reorder_level: string; stock_unit: string }>(
      `SELECT id, name, current_stock, reorder_level, stock_unit
       FROM products WHERE is_active = TRUE AND current_stock <= reorder_level
       ORDER BY current_stock ASC LIMIT 10`,
    ),
    query<{ total: string }>(
      `SELECT COALESCE(SUM(outstanding_amount), 0)::text AS total
       FROM waiter_tabs WHERE status IN ('open', 'partial')`,
    ),
    query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM cashier_shifts WHERE status = 'open'`),
    query<{ dt: string; rev: string; tx: string; exp: string }>(
      `WITH days AS (
         SELECT generate_series(CURRENT_DATE - INTERVAL '13 days', CURRENT_DATE, INTERVAL '1 day')::date AS dt
       ),
       s AS (
         SELECT created_at::date AS dt, SUM(total_amount) AS rev, COUNT(*)::int AS tx
         FROM sales WHERE status NOT IN ('voided', 'refunded')
         GROUP BY created_at::date
       ),
       e AS (
         SELECT expense_date AS dt, SUM(amount) AS exp
         FROM expenses
         GROUP BY expense_date
       )
       SELECT d.dt::text AS dt, COALESCE(s.rev, 0)::text AS rev, COALESCE(s.tx, 0)::text AS tx, COALESCE(e.exp, 0)::text AS exp
       FROM days d
       LEFT JOIN s ON s.dt = d.dt
       LEFT JOIN e ON e.dt = d.dt
       ORDER BY d.dt ASC`,
    ),
    query<{ name: string; qty: string; rev: string }>(
      `SELECT si.product_name_snapshot AS name, SUM(si.quantity)::text AS qty, SUM(si.line_total)::text AS rev
       FROM sale_items si
       JOIN sales s ON s.id = si.sale_id
       WHERE s.status NOT IN ('voided', 'refunded')
       GROUP BY si.product_name_snapshot
       ORDER BY SUM(si.line_total) DESC
       LIMIT 6`,
    ),
    query<{ cat: string; rev: string }>(
      `SELECT COALESCE(c.name, 'Uncategorized') AS cat, SUM(si.line_total)::text AS rev
       FROM sale_items si
       JOIN sales s ON s.id = si.sale_id
       JOIN products p ON p.id = si.product_id
       LEFT JOIN product_categories c ON c.id = p.category_id
       WHERE s.status NOT IN ('voided', 'refunded')
       GROUP BY COALESCE(c.name, 'Uncategorized')
       ORDER BY SUM(si.line_total) DESC`,
    ),
    query<{ qty: string }>(
      `SELECT COALESCE(SUM(si.quantity), 0)::text AS qty
       FROM sale_items si
       JOIN sales s ON s.id = si.sale_id
       WHERE s.status NOT IN ('voided', 'refunded')`,
    ),
  ]);

  const payMap = new Map<string, number>();
  for (const r of payRes.rows) payMap.set(r.payment_method, Number(r.total));

  const totalRevenue = roundTo(Number(totalsRes.rows[0]?.rev ?? 0));
  const totalCogs = roundTo(Number(totalsRes.rows[0]?.cogs ?? 0));
  const totalExpenses = roundTo(Number(expRes.rows[0]?.total ?? 0));
  const grossProfit = roundTo(totalRevenue - totalCogs);
  const netSales = roundTo(totalRevenue - totalExpenses);
  const estimatedNetProfit = roundTo(grossProfit - totalExpenses);

  return sendOk(res, {
    todaySalesCount: Number(todayRes.rows[0]?.cnt ?? 0),
    todayRevenue: roundTo(Number(todayRes.rows[0]?.rev ?? 0)),
    totalRevenue,
    cashSales: roundTo(payMap.get('cash') ?? 0),
    mpesaSales: roundTo(payMap.get('mpesa') ?? 0),
    cardSales: roundTo(payMap.get('card') ?? 0),
    totalExpenses,
    netSales,
    grossProfit,
    estimatedNetProfit,
    productsSold: roundTo(Number(itemsSoldRes.rows[0]?.qty ?? 0), 2),
    lowStockCount: lowStockRes.rows.length,
    outstandingWaiterBalance: roundTo(Number(waiterBalRes.rows[0]?.total ?? 0)),
    activeShiftsCount: Number(shiftsRes.rows[0]?.cnt ?? 0),
    salesOverTime: seriesRes.rows.map((r) => ({
      date: r.dt,
      revenue: roundTo(Number(r.rev)),
      expenses: roundTo(Number(r.exp)),
      transactions: Number(r.tx),
    })),
    salesByPayment: [
      { method: 'Cash', amount: roundTo(payMap.get('cash') ?? 0) },
      { method: 'M-Pesa', amount: roundTo(payMap.get('mpesa') ?? 0) },
      { method: 'Card', amount: roundTo(payMap.get('card') ?? 0) },
    ],
    bestSellingProducts: bestRes.rows.map((r) => ({
      productName: r.name,
      quantity: roundTo(Number(r.qty), 2),
      revenue: roundTo(Number(r.rev)),
    })),
    salesByCategory: catRes.rows.map((r) => ({
      categoryName: r.cat,
      revenue: roundTo(Number(r.rev)),
    })),
    lowStockProducts: lowStockRes.rows.map((r) => ({
      id: r.id,
      name: r.name,
      currentStock: Number(r.current_stock),
      reorderLevel: Number(r.reorder_level),
      stockUnit: r.stock_unit,
    })),
  });
}));

router.get('/sales', requirePermission('reports.sales'), asyncHandler(async (req, res) => {
  const { from, to } = resolveRange(req.query);
  const [daily, byProduct, byCategory, byPayment, byCashier, byWaiter] = await Promise.all([
    query(
      `SELECT created_at::date::text AS date, COUNT(*)::int AS transactions,
              SUM(subtotal) AS subtotal, SUM(discount_total) AS discounts,
              SUM(total_amount) AS revenue, SUM(cogs_total) AS cogs
       FROM sales
       WHERE status NOT IN ('voided', 'refunded') AND created_at::date BETWEEN $1::date AND $2::date
       GROUP BY created_at::date ORDER BY created_at::date DESC`,
      [from, to],
    ),
    query(
      `SELECT si.product_name_snapshot AS product_name, si.selling_unit,
              SUM(si.quantity) AS quantity, SUM(si.line_total) AS revenue, SUM(si.line_cogs) AS cogs
       FROM sale_items si JOIN sales s ON s.id = si.sale_id
       WHERE s.status NOT IN ('voided', 'refunded') AND s.created_at::date BETWEEN $1::date AND $2::date
       GROUP BY si.product_name_snapshot, si.selling_unit
       ORDER BY SUM(si.line_total) DESC`,
      [from, to],
    ),
    query(
      `SELECT COALESCE(c.name, 'Uncategorized') AS category_name,
              SUM(si.quantity) AS quantity, SUM(si.line_total) AS revenue, SUM(si.line_cogs) AS cogs
       FROM sale_items si
       JOIN sales s ON s.id = si.sale_id
       JOIN products p ON p.id = si.product_id
       LEFT JOIN product_categories c ON c.id = p.category_id
       WHERE s.status NOT IN ('voided', 'refunded') AND s.created_at::date BETWEEN $1::date AND $2::date
       GROUP BY COALESCE(c.name, 'Uncategorized')
       ORDER BY SUM(si.line_total) DESC`,
      [from, to],
    ),
    query(
      `SELECT sp.payment_method, COUNT(*)::int AS payments_count, SUM(sp.amount) AS total
       FROM sale_payments sp JOIN sales s ON s.id = sp.sale_id
       WHERE s.status NOT IN ('voided', 'refunded') AND sp.paid_at::date BETWEEN $1::date AND $2::date
       GROUP BY sp.payment_method`,
      [from, to],
    ),
    query(
      `SELECT u.full_name AS cashier_name, COUNT(s.id)::int AS transactions, SUM(s.total_amount) AS revenue
       FROM sales s JOIN users u ON u.id = s.cashier_id
       WHERE s.status NOT IN ('voided', 'refunded') AND s.created_at::date BETWEEN $1::date AND $2::date
       GROUP BY u.full_name ORDER BY SUM(s.total_amount) DESC`,
      [from, to],
    ),
    query(
      `SELECT w.full_name AS waiter_name, COUNT(t.id)::int AS tabs_count,
              SUM(t.total_amount) AS total_taken, SUM(t.settled_amount) AS total_settled,
              SUM(t.outstanding_amount) AS outstanding
       FROM waiter_tabs t JOIN waiters w ON w.id = t.waiter_id
       WHERE t.status <> 'voided' AND t.opened_at::date BETWEEN $1::date AND $2::date
       GROUP BY w.full_name ORDER BY SUM(t.total_amount) DESC`,
      [from, to],
    ),
  ]);

  return sendOk(res, {
    from,
    to,
    daily: daily.rows.map((r) => ({
      date: r.date,
      transactions: r.transactions,
      subtotal: Number(r.subtotal),
      discounts: Number(r.discounts),
      revenue: Number(r.revenue),
      cogs: Number(r.cogs),
      grossProfit: roundTo(Number(r.revenue) - Number(r.cogs)),
    })),
    byProduct: byProduct.rows.map((r) => ({
      productName: r.product_name,
      sellingUnit: r.selling_unit,
      quantity: Number(r.quantity),
      revenue: Number(r.revenue),
      cogs: Number(r.cogs),
      grossProfit: roundTo(Number(r.revenue) - Number(r.cogs)),
    })),
    byCategory: byCategory.rows.map((r) => ({
      categoryName: r.category_name,
      quantity: Number(r.quantity),
      revenue: Number(r.revenue),
      cogs: Number(r.cogs),
      grossProfit: roundTo(Number(r.revenue) - Number(r.cogs)),
    })),
    byPayment: byPayment.rows.map((r) => ({
      paymentMethod: r.payment_method,
      count: r.payments_count,
      total: Number(r.total),
    })),
    byCashier: byCashier.rows.map((r) => ({
      cashierName: r.cashier_name,
      transactions: r.transactions,
      revenue: Number(r.revenue),
    })),
    byWaiter: byWaiter.rows.map((r) => ({
      waiterName: r.waiter_name,
      tabsCount: r.tabs_count,
      totalTaken: Number(r.total_taken),
      totalSettled: Number(r.total_settled),
      outstanding: Number(r.outstanding),
    })),
  });
}));

router.get('/inventory', requirePermission('inventory.view'), asyncHandler(async (_req, res) => {
  const result = await query(
    `SELECT p.id, p.name, p.sku, COALESCE(c.name, 'Uncategorized') AS category_name,
            p.stock_unit, p.current_stock, p.reorder_level, p.purchase_price, p.selling_price,
            (p.current_stock * p.purchase_price) AS cost_value,
            (p.current_stock * p.selling_price) AS retail_value
     FROM products p
     LEFT JOIN product_categories c ON c.id = p.category_id
     WHERE p.is_active = TRUE
     ORDER BY cost_value DESC`,
  );
  return sendOk(res, result.rows.map((r) => ({
    id: r.id,
    name: r.name,
    sku: r.sku,
    categoryName: r.category_name,
    stockUnit: r.stock_unit,
    currentStock: Number(r.current_stock),
    reorderLevel: Number(r.reorder_level),
    purchasePrice: Number(r.purchase_price),
    sellingPrice: Number(r.selling_price),
    costValue: roundTo(Number(r.cost_value)),
    retailValue: roundTo(Number(r.retail_value)),
    potentialMargin: roundTo(Number(r.retail_value) - Number(r.cost_value)),
  })));
}));

router.get('/financial', requirePermission('reports.financial'), asyncHandler(async (req, res) => {
  const { from, to } = resolveRange(req.query);
  const [salesRes, expRes, expCatRes, recRes] = await Promise.all([
    query<{ rev: string; cogs: string; disc: string; tax: string; cnt: string }>(
      `SELECT COALESCE(SUM(total_amount), 0)::text AS rev,
              COALESCE(SUM(cogs_total), 0)::text AS cogs,
              COALESCE(SUM(discount_total), 0)::text AS disc,
              COALESCE(SUM(tax_total), 0)::text AS tax,
              COUNT(*)::text AS cnt
       FROM sales WHERE status NOT IN ('voided', 'refunded') AND created_at::date BETWEEN $1::date AND $2::date`,
      [from, to],
    ),
    query<{ total: string }>(
      `SELECT COALESCE(SUM(amount), 0)::text AS total FROM expenses WHERE expense_date BETWEEN $1::date AND $2::date`,
      [from, to],
    ),
    query<{ name: string; total: string }>(
      `SELECT COALESCE(ec.name, 'Uncategorized') AS name, SUM(e.amount)::text AS total
       FROM expenses e LEFT JOIN expense_categories ec ON ec.id = e.category_id
       WHERE e.expense_date BETWEEN $1::date AND $2::date
       GROUP BY COALESCE(ec.name, 'Uncategorized') ORDER BY SUM(e.amount) DESC`,
      [from, to],
    ),
    query<{ cnt: string; variance_total: string }>(
      `SELECT COUNT(*)::text AS cnt, COALESCE(SUM(cash_variance), 0)::text AS variance_total
       FROM cashier_shifts WHERE status IN ('closed', 'reconciled') AND opened_at::date BETWEEN $1::date AND $2::date`,
      [from, to],
    ),
  ]);

  const revenue = roundTo(Number(salesRes.rows[0]?.rev ?? 0));
  const cogs = roundTo(Number(salesRes.rows[0]?.cogs ?? 0));
  const discounts = roundTo(Number(salesRes.rows[0]?.disc ?? 0));
  const tax = roundTo(Number(salesRes.rows[0]?.tax ?? 0));
  const expenses = roundTo(Number(expRes.rows[0]?.total ?? 0));
  const grossProfit = roundTo(revenue - cogs);
  const netProfit = roundTo(grossProfit - expenses);

  return sendOk(res, {
    from,
    to,
    transactions: Number(salesRes.rows[0]?.cnt ?? 0),
    revenue,
    discounts,
    tax,
    cogs,
    grossProfit,
    grossMarginPercent: revenue > 0 ? roundTo((grossProfit / revenue) * 100, 1) : 0,
    expenses,
    netProfit,
    netMarginPercent: revenue > 0 ? roundTo((netProfit / revenue) * 100, 1) : 0,
    closedShifts: Number(recRes.rows[0]?.cnt ?? 0),
    cashVarianceTotal: roundTo(Number(recRes.rows[0]?.variance_total ?? 0)),
    expensesByCategory: expCatRes.rows.map((r) => ({ categoryName: r.name, total: roundTo(Number(r.total)) })),
    methodology: 'Revenue reflects completed/partial non-voided sales totals. Gross Profit = Revenue - Cost of Goods Sold (using purchase cost snapshots at sale time, adjusted by wastage-inclusive shot conversion). Net Profit = Gross Profit - Operating Expenses.',
  });
}));

export default router;
