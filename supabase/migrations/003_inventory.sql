-- GALAXY INN POS — Migration 003: Inventory, Multi-Unit Serving (Bottle / Shot), Batches & Movements

CREATE TABLE IF NOT EXISTS product_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(80) NOT NULL UNIQUE,
  slug VARCHAR(80) NOT NULL UNIQUE,
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS product_brands (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(80) NOT NULL UNIQUE,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(160) NOT NULL UNIQUE,
  contact_person VARCHAR(120),
  phone VARCHAR(40),
  email VARCHAR(255),
  address TEXT,
  payment_terms VARCHAR(80),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  allow_negative_stock BOOLEAN NOT NULL DEFAULT FALSE,
  default_low_stock_threshold NUMERIC(14,4) NOT NULL DEFAULT 5.0000,
  default_wastage_percent NUMERIC(6,3) NOT NULL DEFAULT 0.000 CHECK (default_wastage_percent >= 0 AND default_wastage_percent < 50),
  require_batch_on_receive BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Stock is stored in base stock_unit (e.g. Bottle).
-- When a product is sold by shot (allow_shot_sales = TRUE):
-- effective_shots_per_bottle = (bottle_volume_ml / shot_volume_ml) * (1 - wastage_percent / 100)
-- Each shot sold deducts (1 / effective_shots_per_bottle) from current_stock, guaranteeing
-- the exact same physical bottle stock is never counted twice.
CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(160) NOT NULL,
  category_id UUID REFERENCES product_categories(id) ON DELETE SET NULL,
  brand_id UUID REFERENCES product_brands(id) ON DELETE SET NULL,
  sku VARCHAR(80) UNIQUE,
  barcode VARCHAR(80) UNIQUE,
  description TEXT,
  stock_unit VARCHAR(32) NOT NULL DEFAULT 'bottle',
  bottle_size_label VARCHAR(40),
  bottle_volume_ml NUMERIC(12,2) CHECK (bottle_volume_ml IS NULL OR bottle_volume_ml > 0),
  allow_shot_sales BOOLEAN NOT NULL DEFAULT FALSE,
  shot_volume_ml NUMERIC(10,2) CHECK (shot_volume_ml IS NULL OR shot_volume_ml > 0),
  wastage_percent NUMERIC(6,3) NOT NULL DEFAULT 0.000 CHECK (wastage_percent >= 0 AND wastage_percent < 50),
  saleable_shots_per_bottle NUMERIC(10,4),
  shot_selling_price NUMERIC(14,2) CHECK (shot_selling_price IS NULL OR shot_selling_price >= 0),
  purchase_price NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (purchase_price >= 0),
  selling_price NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (selling_price >= 0),
  current_stock NUMERIC(14,4) NOT NULL DEFAULT 0.0000 CHECK (current_stock >= 0),
  reorder_level NUMERIC(14,4) NOT NULL DEFAULT 5.0000 CHECK (reorder_level >= 0),
  image_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (allow_shot_sales = FALSE) OR
    (bottle_volume_ml IS NOT NULL AND shot_volume_ml IS NOT NULL AND shot_selling_price IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_brand ON products(brand_id);
CREATE INDEX IF NOT EXISTS idx_products_active ON products(is_active);
CREATE INDEX IF NOT EXISTS idx_products_name_lower ON products(LOWER(name));

CREATE TABLE IF NOT EXISTS product_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name VARCHAR(80) NOT NULL,
  selling_unit VARCHAR(32) NOT NULL CHECK (selling_unit IN ('bottle', 'shot', 'glass', 'pack', 'unit')),
  unit_multiplier NUMERIC(14,6) NOT NULL CHECK (unit_multiplier > 0),
  selling_price NUMERIC(14,2) NOT NULL CHECK (selling_price >= 0),
  barcode VARCHAR(80) UNIQUE,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (product_id, name)
);

CREATE INDEX IF NOT EXISTS idx_product_variants_product ON product_variants(product_id);

CREATE TABLE IF NOT EXISTS stock_purchase_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_number VARCHAR(80) NOT NULL UNIQUE,
  supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
  invoice_number VARCHAR(80),
  purchase_date DATE NOT NULL DEFAULT CURRENT_DATE,
  total_cost NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (total_cost >= 0),
  payment_status VARCHAR(24) NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid', 'partial', 'unpaid')),
  notes TEXT,
  received_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stock_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  purchase_record_id UUID REFERENCES stock_purchase_records(id) ON DELETE SET NULL,
  supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
  batch_code VARCHAR(80) NOT NULL,
  quantity_received NUMERIC(14,4) NOT NULL CHECK (quantity_received > 0),
  quantity_remaining NUMERIC(14,4) NOT NULL CHECK (quantity_remaining >= 0),
  unit_cost NUMERIC(14,2) NOT NULL CHECK (unit_cost >= 0),
  received_date DATE NOT NULL DEFAULT CURRENT_DATE,
  expiry_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stock_batches_product ON stock_batches(product_id);

CREATE TABLE IF NOT EXISTS stock_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  adjustment_type VARCHAR(32) NOT NULL CHECK (adjustment_type IN ('count_correction', 'wastage', 'breakage', 'spillage', 'expired', 'complimentary', 'opening_balance', 'other')),
  quantity_delta NUMERIC(14,4) NOT NULL,
  previous_stock NUMERIC(14,4) NOT NULL,
  new_stock NUMERIC(14,4) NOT NULL,
  reason TEXT NOT NULL,
  adjusted_by UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stock_adjustments_product ON stock_adjustments(product_id);

-- Every single stock change generates an immutable movement record
CREATE TABLE IF NOT EXISTS stock_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  movement_type VARCHAR(32) NOT NULL CHECK (movement_type IN ('receive', 'sale_bottle', 'sale_shot', 'sale_unit', 'refund', 'void', 'adjustment', 'wastage', 'transfer')),
  quantity_delta NUMERIC(14,4) NOT NULL,
  quantity_before NUMERIC(14,4) NOT NULL,
  quantity_after NUMERIC(14,4) NOT NULL,
  selling_unit VARCHAR(32),
  serving_count NUMERIC(12,4),
  unit_cost NUMERIC(14,2),
  reference_type VARCHAR(40),
  reference_id UUID,
  notes TEXT,
  performed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stock_movements_product_time ON stock_movements(product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_type_time ON stock_movements(movement_type, created_at DESC);

DROP TRIGGER IF EXISTS trg_product_categories_updated_at ON product_categories;
CREATE TRIGGER trg_product_categories_updated_at BEFORE UPDATE ON product_categories FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_product_brands_updated_at ON product_brands;
CREATE TRIGGER trg_product_brands_updated_at BEFORE UPDATE ON product_brands FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_suppliers_updated_at ON suppliers;
CREATE TRIGGER trg_suppliers_updated_at BEFORE UPDATE ON suppliers FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_products_updated_at ON products;
CREATE TRIGGER trg_products_updated_at BEFORE UPDATE ON products FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE product_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_brands ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_purchase_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;
