-- GALAXY INN POS — Migration 006: Cashier Shifts, Expenses, Financial Records & Immutable Audit Logs

CREATE TABLE IF NOT EXISTS cashier_shifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_code VARCHAR(40) NOT NULL UNIQUE,
  cashier_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status VARCHAR(24) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'reconciled')),
  opening_cash NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (opening_cash >= 0),
  expected_cash NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  closing_cash NUMERIC(14,2),
  cash_variance NUMERIC(14,2),
  total_cash_sales NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  total_mpesa_sales NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  total_card_sales NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  total_expenses NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  total_withdrawals NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  notes TEXT,
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cashier_shifts_cashier_status ON cashier_shifts(cashier_id, status);
CREATE INDEX IF NOT EXISTS idx_cashier_shifts_opened_at ON cashier_shifts(opened_at DESC);

CREATE TABLE IF NOT EXISTS shift_cash_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_id UUID NOT NULL REFERENCES cashier_shifts(id) ON DELETE RESTRICT,
  movement_type VARCHAR(24) NOT NULL CHECK (movement_type IN ('cash_in', 'expense', 'withdrawal', 'float_topup')),
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  description TEXT NOT NULL,
  reference_type VARCHAR(40),
  reference_id UUID,
  recorded_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_shift_cash_movements_shift ON shift_cash_movements(shift_id);

CREATE TABLE IF NOT EXISTS shift_reconciliations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_id UUID NOT NULL UNIQUE REFERENCES cashier_shifts(id) ON DELETE RESTRICT,
  expected_cash NUMERIC(14,2) NOT NULL,
  actual_cash NUMERIC(14,2) NOT NULL,
  variance NUMERIC(14,2) NOT NULL,
  approval_status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending', 'approved', 'flagged')),
  review_notes TEXT,
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expense_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(80) NOT NULL UNIQUE,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id UUID REFERENCES expense_categories(id) ON DELETE SET NULL,
  shift_id UUID REFERENCES cashier_shifts(id) ON DELETE SET NULL,
  supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
  expense_type VARCHAR(32) NOT NULL DEFAULT 'operating' CHECK (expense_type IN ('operating', 'supplier_payment', 'withdrawal', 'utilities', 'wages', 'other')),
  title VARCHAR(160) NOT NULL,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  payment_method VARCHAR(24) NOT NULL CHECK (payment_method IN ('cash', 'mpesa', 'card', 'bank_transfer')),
  reference_number VARCHAR(80),
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT,
  recorded_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_category ON expenses(category_id);

CREATE TABLE IF NOT EXISTS cash_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_id UUID REFERENCES cashier_shifts(id) ON DELETE SET NULL,
  direction VARCHAR(8) NOT NULL CHECK (direction IN ('in', 'out')),
  source_type VARCHAR(32) NOT NULL CHECK (source_type IN ('sale', 'waiter_settlement', 'expense', 'withdrawal', 'refund', 'float')),
  source_id UUID,
  payment_method VARCHAR(24) NOT NULL CHECK (payment_method IN ('cash', 'mpesa', 'card', 'bank_transfer')),
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  description TEXT,
  recorded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cash_movements_time ON cash_movements(created_at DESC);

CREATE TABLE IF NOT EXISTS financial_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  record_type VARCHAR(32) NOT NULL CHECK (record_type IN ('revenue', 'refund', 'void_reversal', 'expense', 'supplier_payment', 'withdrawal')),
  source_type VARCHAR(40) NOT NULL,
  source_id UUID NOT NULL,
  payment_method VARCHAR(24) CHECK (payment_method IN ('cash', 'mpesa', 'card', 'bank_transfer')),
  amount NUMERIC(14,2) NOT NULL,
  record_date DATE NOT NULL DEFAULT CURRENT_DATE,
  description TEXT,
  recorded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Prevents duplicate financial records for the same originating transaction
  UNIQUE (source_type, source_id, record_type, payment_method)
);

CREATE INDEX IF NOT EXISTS idx_financial_records_date ON financial_records(record_date DESC);

-- Immutable Audit Log
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  user_email VARCHAR(255),
  action VARCHAR(80) NOT NULL,
  entity_type VARCHAR(60) NOT NULL,
  entity_id VARCHAR(120),
  ip_address VARCHAR(64),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);

CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs records are immutable and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

-- Add deferred cross-module foreign keys cleanly
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_sales_shift') THEN
    ALTER TABLE sales ADD CONSTRAINT fk_sales_shift FOREIGN KEY (shift_id) REFERENCES cashier_shifts(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_sales_waiter') THEN
    ALTER TABLE sales ADD CONSTRAINT fk_sales_waiter FOREIGN KEY (waiter_id) REFERENCES waiters(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_sale_payments_shift') THEN
    ALTER TABLE sale_payments ADD CONSTRAINT fk_sale_payments_shift FOREIGN KEY (shift_id) REFERENCES cashier_shifts(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_sale_refunds_shift') THEN
    ALTER TABLE sale_refunds ADD CONSTRAINT fk_sale_refunds_shift FOREIGN KEY (shift_id) REFERENCES cashier_shifts(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_waiter_settlements_shift') THEN
    ALTER TABLE waiter_settlements ADD CONSTRAINT fk_waiter_settlements_shift FOREIGN KEY (shift_id) REFERENCES cashier_shifts(id) ON DELETE SET NULL;
  END IF;
END $$;

DROP TRIGGER IF EXISTS trg_cashier_shifts_updated_at ON cashier_shifts;
CREATE TRIGGER trg_cashier_shifts_updated_at BEFORE UPDATE ON cashier_shifts FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE cashier_shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE shift_cash_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE shift_reconciliations ENABLE ROW LEVEL SECURITY;
ALTER TABLE expense_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE cash_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
