-- GALAXY INN POS — Safe Initial Configuration Seed
-- Contains ONLY roles, permissions, default business config, categories, and expense categories.
-- Contains NO hardcoded passwords or fake business transactions.

INSERT INTO roles (code, name, description, is_system) VALUES
  ('SUPER_ADMIN', 'Super Administrator', 'Full access to all settings, users, permissions, finances, inventory, and POS.', TRUE),
  ('ADMIN_1', 'Operations Administrator', 'Manages inventory, waiters, expenses, shifts, reports, and sales.', TRUE),
  ('ADMIN_2', 'Floor Administrator', 'Manages inventory viewing, waiters, shifts, and operational reports.', TRUE),
  ('CASHIER', 'Cashier', 'Operates POS register, opens/closes own shift, records sales and waiter settlements.', TRUE)
ON CONFLICT (code) DO NOTHING;

INSERT INTO permissions (code, module, description) VALUES
  ('pos.sell', 'pos', 'Create and complete POS sales'),
  ('pos.discount', 'pos', 'Apply discounts during checkout'),
  ('sales.view', 'sales', 'View sales history and receipts'),
  ('sales.void', 'sales', 'Void completed or open sales'),
  ('sales.refund', 'sales', 'Issue sale refunds'),
  ('inventory.view', 'inventory', 'View products, stock levels, and movements'),
  ('inventory.manage', 'inventory', 'Create, edit, archive products, categories, brands, suppliers'),
  ('inventory.receive', 'inventory', 'Receive incoming supplier stock batches'),
  ('inventory.adjust', 'inventory', 'Perform stock count adjustments and wastage deductions'),
  ('waiters.view', 'waiters', 'View waiters, tabs, and statements'),
  ('waiters.manage', 'waiters', 'Create, edit, and deactivate waiter profiles'),
  ('waiters.settle', 'waiters', 'Record partial or full waiter tab settlements'),
  ('shifts.operate', 'shifts', 'Open and close own cashier shift'),
  ('shifts.view_all', 'shifts', 'View all cashier shifts'),
  ('shifts.reconcile', 'shifts', 'Review and approve shift reconciliations'),
  ('expenses.view', 'expenses', 'View expenses and cash movements'),
  ('expenses.manage', 'expenses', 'Record business expenses and supplier payments'),
  ('reports.dashboard', 'reports', 'View executive dashboard metrics'),
  ('reports.sales', 'reports', 'View and export sales reports'),
  ('reports.financial', 'reports', 'View profit, valuation, and financial reports'),
  ('users.manage', 'users', 'Manage staff user accounts and role permissions'),
  ('settings.manage', 'settings', 'Update business, receipt, and operating hours settings'),
  ('audit.view', 'audit', 'View immutable system audit logs')
ON CONFLICT (code) DO NOTHING;

-- SUPER_ADMIN gets all permissions
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p WHERE r.code = 'SUPER_ADMIN'
ON CONFLICT DO NOTHING;

-- ADMIN_1 permissions
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
  'pos.sell', 'pos.discount', 'sales.view', 'sales.void', 'sales.refund',
  'inventory.view', 'inventory.manage', 'inventory.receive', 'inventory.adjust',
  'waiters.view', 'waiters.manage', 'waiters.settle',
  'shifts.operate', 'shifts.view_all', 'shifts.reconcile',
  'expenses.view', 'expenses.manage',
  'reports.dashboard', 'reports.sales', 'reports.financial',
  'audit.view'
) WHERE r.code = 'ADMIN_1'
ON CONFLICT DO NOTHING;

-- ADMIN_2 permissions
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
  'pos.sell', 'sales.view',
  'inventory.view', 'inventory.receive',
  'waiters.view', 'waiters.manage', 'waiters.settle',
  'shifts.operate', 'shifts.view_all',
  'expenses.view', 'expenses.manage',
  'reports.dashboard', 'reports.sales'
) WHERE r.code = 'ADMIN_2'
ON CONFLICT DO NOTHING;

-- CASHIER permissions
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
  'pos.sell', 'sales.view',
  'inventory.view',
  'waiters.view', 'waiters.settle',
  'shifts.operate',
  'expenses.manage'
) WHERE r.code = 'CASHIER'
ON CONFLICT DO NOTHING;

-- Default business & receipt configuration (singleton rows)
INSERT INTO business_settings (id, business_name, tagline, currency_code, currency_symbol, timezone)
VALUES (1, 'GALAXY INN', 'Lounge & Spirits Hospitality', 'KES', 'KES', 'Africa/Nairobi')
ON CONFLICT (id) DO NOTHING;

INSERT INTO business_receipt_settings (id) VALUES (1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO inventory_settings (id) VALUES (1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO business_operating_hours (day_of_week, day_name, is_closed, open_time, close_time) VALUES
  (0, 'Sunday', FALSE, '12:00:00', '23:30:00'),
  (1, 'Monday', FALSE, '12:00:00', '23:30:00'),
  (2, 'Tuesday', FALSE, '12:00:00', '23:30:00'),
  (3, 'Wednesday', FALSE, '12:00:00', '23:30:00'),
  (4, 'Thursday', FALSE, '12:00:00', '01:00:00'),
  (5, 'Friday', FALSE, '11:00:00', '03:00:00'),
  (6, 'Saturday', FALSE, '11:00:00', '03:00:00')
ON CONFLICT (day_of_week) DO NOTHING;

INSERT INTO product_categories (name, slug, description, sort_order) VALUES
  ('Spirits', 'spirits', 'Gin, whiskey, vodka, rum, tequila, brandy', 1),
  ('Beers', 'beers', 'Bottled and canned local and imported beers', 2),
  ('Wines', 'wines', 'Red, white, rose, and sparkling wines', 3),
  ('Soft Drinks', 'soft-drinks', 'Sodas, water, juices, energy drinks, mixers', 4),
  ('Cocktails', 'cocktails', 'House signatures and mixed pours', 5),
  ('Other', 'other', 'Snacks, garnishes, and miscellaneous items', 6)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO expense_categories (name, description) VALUES
  ('Stock & Suppliers', 'Direct supplier invoices and beverage restocking'),
  ('Utilities', 'Electricity, water, internet, and gas'),
  ('Staff Wages & Casuals', 'Payroll, casual labor, and tips payout'),
  ('Maintenance & Repairs', 'Equipment, refrigeration, and lounge repairs'),
  ('Licenses & Compliance', 'County permits, liquor license, and taxes'),
  ('Transport & Logistics', 'Delivery fuel, courier, and errands'),
  ('Cleaning & Supplies', 'Glassware, detergents, tissues, and bar consumables'),
  ('Other', 'General operating expenses')
ON CONFLICT (name) DO NOTHING;
