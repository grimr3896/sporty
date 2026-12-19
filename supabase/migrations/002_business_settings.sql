-- GALAXY INN POS — Migration 002: Business Settings, Receipt Config & Operating Hours

CREATE TABLE IF NOT EXISTS business_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  business_name VARCHAR(160) NOT NULL DEFAULT 'GALAXY INN',
  tagline VARCHAR(200),
  logo_url TEXT,
  contact_phone VARCHAR(40),
  contact_email VARCHAR(255),
  location TEXT,
  tax_pin VARCHAR(60),
  currency_code VARCHAR(8) NOT NULL DEFAULT 'KES',
  currency_symbol VARCHAR(8) NOT NULL DEFAULT 'KES',
  tax_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  tax_rate_percent NUMERIC(6,3) NOT NULL DEFAULT 0 CHECK (tax_rate_percent >= 0 AND tax_rate_percent <= 100),
  prices_include_tax BOOLEAN NOT NULL DEFAULT TRUE,
  timezone VARCHAR(64) NOT NULL DEFAULT 'Africa/Nairobi',
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS business_receipt_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  header_text TEXT DEFAULT 'Thank you for visiting Galaxy Inn',
  footer_text TEXT DEFAULT 'Goods once sold are subject to lounge policy. Please check your receipt.',
  show_logo BOOLEAN NOT NULL DEFAULT TRUE,
  show_cashier_name BOOLEAN NOT NULL DEFAULT TRUE,
  show_waiter_name BOOLEAN NOT NULL DEFAULT TRUE,
  show_tax_breakdown BOOLEAN NOT NULL DEFAULT TRUE,
  show_barcode BOOLEAN NOT NULL DEFAULT FALSE,
  receipt_prefix VARCHAR(16) NOT NULL DEFAULT 'GI',
  paper_width_mm INTEGER NOT NULL DEFAULT 80 CHECK (paper_width_mm IN (58, 80)),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS business_operating_hours (
  id SERIAL PRIMARY KEY,
  day_of_week SMALLINT NOT NULL UNIQUE CHECK (day_of_week BETWEEN 0 AND 6),
  day_name VARCHAR(16) NOT NULL,
  is_closed BOOLEAN NOT NULL DEFAULT FALSE,
  open_time TIME NOT NULL DEFAULT '10:00:00',
  close_time TIME NOT NULL DEFAULT '02:00:00',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_business_settings_updated_at ON business_settings;
CREATE TRIGGER trg_business_settings_updated_at
  BEFORE UPDATE ON business_settings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_business_receipt_settings_updated_at ON business_receipt_settings;
CREATE TRIGGER trg_business_receipt_settings_updated_at
  BEFORE UPDATE ON business_receipt_settings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE business_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_receipt_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_operating_hours ENABLE ROW LEVEL SECURITY;
