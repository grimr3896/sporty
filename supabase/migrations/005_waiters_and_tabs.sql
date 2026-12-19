-- GALAXY INN POS — Migration 005: Waiter Accountability (No POS Login Accounts)

CREATE TABLE IF NOT EXISTS waiters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name VARCHAR(120) NOT NULL,
  staff_code VARCHAR(40) UNIQUE,
  phone VARCHAR(40),
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_waiters_active ON waiters(is_active);

CREATE TABLE IF NOT EXISTS waiter_tabs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  waiter_id UUID NOT NULL REFERENCES waiters(id) ON DELETE RESTRICT,
  sale_id UUID NOT NULL UNIQUE REFERENCES sales(id) ON DELETE RESTRICT,
  table_label VARCHAR(40),
  total_amount NUMERIC(14,2) NOT NULL CHECK (total_amount >= 0),
  settled_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (settled_amount >= 0),
  outstanding_amount NUMERIC(14,2) NOT NULL CHECK (outstanding_amount >= 0),
  status VARCHAR(24) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'partial', 'settled', 'voided')),
  opened_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  settled_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_waiter_tabs_waiter_status ON waiter_tabs(waiter_id, status);

CREATE TABLE IF NOT EXISTS waiter_tab_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tab_id UUID NOT NULL REFERENCES waiter_tabs(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  product_name_snapshot VARCHAR(160) NOT NULL,
  selling_unit VARCHAR(24) NOT NULL CHECK (selling_unit IN ('bottle', 'shot', 'glass', 'pack', 'unit')),
  quantity NUMERIC(14,4) NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(14,2) NOT NULL CHECK (unit_price >= 0),
  line_total NUMERIC(14,2) NOT NULL CHECK (line_total >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_waiter_tab_items_tab ON waiter_tab_items(tab_id);

CREATE TABLE IF NOT EXISTS waiter_settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  waiter_id UUID NOT NULL REFERENCES waiters(id) ON DELETE RESTRICT,
  tab_id UUID NOT NULL REFERENCES waiter_tabs(id) ON DELETE RESTRICT,
  sale_id UUID NOT NULL REFERENCES sales(id) ON DELETE RESTRICT,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  payment_method VARCHAR(24) NOT NULL CHECK (payment_method IN ('cash', 'mpesa', 'card')),
  reference_code VARCHAR(120),
  notes TEXT,
  recorded_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  shift_id UUID,
  settled_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_waiter_settlements_waiter_time ON waiter_settlements(waiter_id, settled_at DESC);
CREATE INDEX IF NOT EXISTS idx_waiter_settlements_tab ON waiter_settlements(tab_id);

DROP TRIGGER IF EXISTS trg_waiters_updated_at ON waiters;
CREATE TRIGGER trg_waiters_updated_at BEFORE UPDATE ON waiters FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_waiter_tabs_updated_at ON waiter_tabs;
CREATE TRIGGER trg_waiter_tabs_updated_at BEFORE UPDATE ON waiter_tabs FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE waiters ENABLE ROW LEVEL SECURITY;
ALTER TABLE waiter_tabs ENABLE ROW LEVEL SECURITY;
ALTER TABLE waiter_tab_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE waiter_settlements ENABLE ROW LEVEL SECURITY;
