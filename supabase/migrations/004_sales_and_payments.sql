-- GALAXY INN POS — Migration 004: Sales, Items, Split Payments, Discounts, Voids & Refunds
-- Waiters & cashier_shifts tables are created in 005/006; foreign keys referencing them are added in 006 after all tables exist.

CREATE SEQUENCE IF NOT EXISTS receipt_number_seq START 1001;

CREATE TABLE IF NOT EXISTS sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number VARCHAR(40) NOT NULL UNIQUE,
  idempotency_key VARCHAR(120) UNIQUE,
  cashier_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  shift_id UUID,
  waiter_id UUID,
  customer_name VARCHAR(120),
  table_label VARCHAR(40),
  sale_type VARCHAR(24) NOT NULL DEFAULT 'direct' CHECK (sale_type IN ('direct', 'waiter_tab')),
  status VARCHAR(24) NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'awaiting_payment', 'partial', 'refunded', 'voided')),
  subtotal NUMERIC(14,2) NOT NULL CHECK (subtotal >= 0),
  discount_total NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (discount_total >= 0),
  tax_total NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (tax_total >= 0),
  total_amount NUMERIC(14,2) NOT NULL CHECK (total_amount >= 0),
  amount_paid NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (amount_paid >= 0),
  change_given NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (change_given >= 0),
  cogs_total NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (cogs_total >= 0),
  notes TEXT,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_cashier ON sales(cashier_id);
CREATE INDEX IF NOT EXISTS idx_sales_status ON sales(status);
CREATE INDEX IF NOT EXISTS idx_sales_waiter ON sales(waiter_id);
CREATE INDEX IF NOT EXISTS idx_sales_shift ON sales(shift_id);

CREATE TABLE IF NOT EXISTS sale_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID NOT NULL REFERENCES sales(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  product_name_snapshot VARCHAR(160) NOT NULL,
  sku_snapshot VARCHAR(80),
  selling_unit VARCHAR(24) NOT NULL CHECK (selling_unit IN ('bottle', 'shot', 'glass', 'pack', 'unit')),
  quantity NUMERIC(14,4) NOT NULL CHECK (quantity > 0),
  stock_deducted NUMERIC(14,4) NOT NULL CHECK (stock_deducted > 0),
  unit_price NUMERIC(14,2) NOT NULL CHECK (unit_price >= 0),
  unit_cost_snapshot NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (unit_cost_snapshot >= 0),
  line_discount NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (line_discount >= 0),
  line_total NUMERIC(14,2) NOT NULL CHECK (line_total >= 0),
  line_cogs NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (line_cogs >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_items_product ON sale_items(product_id);

CREATE TABLE IF NOT EXISTS sale_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID NOT NULL REFERENCES sales(id) ON DELETE RESTRICT,
  payment_method VARCHAR(24) NOT NULL CHECK (payment_method IN ('cash', 'mpesa', 'card')),
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  reference_code VARCHAR(120),
  received_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  shift_id UUID,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sale_payments_sale ON sale_payments(sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_payments_method_time ON sale_payments(payment_method, paid_at DESC);

CREATE TABLE IF NOT EXISTS sale_discounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  discount_type VARCHAR(16) NOT NULL CHECK (discount_type IN ('fixed', 'percent')),
  discount_value NUMERIC(14,4) NOT NULL CHECK (discount_value >= 0),
  discount_amount NUMERIC(14,2) NOT NULL CHECK (discount_amount >= 0),
  reason TEXT,
  applied_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sale_voids (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID NOT NULL UNIQUE REFERENCES sales(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL,
  restock_items BOOLEAN NOT NULL DEFAULT TRUE,
  voided_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  voided_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sale_refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID NOT NULL REFERENCES sales(id) ON DELETE RESTRICT,
  refund_amount NUMERIC(14,2) NOT NULL CHECK (refund_amount > 0),
  payment_method VARCHAR(24) NOT NULL CHECK (payment_method IN ('cash', 'mpesa', 'card')),
  reason TEXT NOT NULL,
  restock_items BOOLEAN NOT NULL DEFAULT TRUE,
  reference_code VARCHAR(120),
  refunded_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  shift_id UUID,
  refunded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sale_refunds_sale ON sale_refunds(sale_id);

DROP TRIGGER IF EXISTS trg_sales_updated_at ON sales;
CREATE TRIGGER trg_sales_updated_at BEFORE UPDATE ON sales FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE sale_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE sale_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE sale_discounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE sale_voids ENABLE ROW LEVEL SECURITY;
ALTER TABLE sale_refunds ENABLE ROW LEVEL SECURITY;
