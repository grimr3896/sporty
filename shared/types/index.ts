import type {
  RoleCode,
  SellingUnit,
  PaymentMethod,
  ExpensePaymentMethod,
  ExpenseType,
} from '../constants/index.ts';

export interface AuthUser {
  id: string;
  email: string;
  username: string;
  fullName: string;
  phone: string | null;
  role: RoleCode;
  roleName: string;
  permissions: string[];
  isActive: boolean;
  lastLoginAt: string | null;
}

export interface HealthStatus {
  status: 'ok' | 'degraded' | 'unconfigured';
  api: 'ok';
  database: 'connected' | 'unconfigured' | 'disconnected';
  databaseLatencyMs: number | null;
  migrationsApplied: number | null;
  hasUsers: boolean | null;
  projectRef: string;
  timestamp: string;
  message?: string;
}

export interface SetupStatus {
  databaseReady: boolean;
  hasSuperAdmin: boolean;
  envBootstrapConfigured: boolean;
  setupRequired: boolean;
  message?: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  productCount?: number;
}

export interface Brand {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
}

export interface Supplier {
  id: string;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  paymentTerms: string | null;
  isActive: boolean;
}

export interface Product {
  id: string;
  name: string;
  categoryId: string | null;
  categoryName: string | null;
  brandId: string | null;
  brandName: string | null;
  sku: string | null;
  barcode: string | null;
  description: string | null;
  stockUnit: string;
  bottleSizeLabel: string | null;
  bottleVolumeMl: number | null;
  allowShotSales: boolean;
  shotVolumeMl: number | null;
  wastagePercent: number;
  saleableShotsPerBottle: number | null;
  shotSellingPrice: number | null;
  purchasePrice: number;
  sellingPrice: number;
  currentStock: number;
  reorderLevel: number;
  imageUrl: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StockMovement {
  id: string;
  productId: string;
  productName: string;
  movementType: string;
  quantityDelta: number;
  quantityBefore: number;
  quantityAfter: number;
  sellingUnit: string | null;
  servingCount: number | null;
  unitCost: number | null;
  referenceType: string | null;
  referenceId: string | null;
  notes: string | null;
  performedByName: string | null;
  createdAt: string;
}

export interface SaleItem {
  id: string;
  productId: string;
  productName: string;
  sku: string | null;
  sellingUnit: SellingUnit;
  quantity: number;
  stockDeducted: number;
  unitPrice: number;
  unitCostSnapshot: number;
  lineDiscount: number;
  lineTotal: number;
  lineCogs: number;
}

export interface SalePayment {
  id: string;
  paymentMethod: PaymentMethod;
  amount: number;
  referenceCode: string | null;
  receivedByName?: string | null;
  paidAt: string;
}

export interface Sale {
  id: string;
  receiptNumber: string;
  cashierId: string;
  cashierName: string;
  shiftId: string | null;
  waiterId: string | null;
  waiterName: string | null;
  customerName: string | null;
  tableLabel: string | null;
  saleType: 'direct' | 'waiter_tab';
  status: 'completed' | 'awaiting_payment' | 'partial' | 'refunded' | 'voided';
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  totalAmount: number;
  amountPaid: number;
  changeGiven: number;
  cogsTotal: number;
  notes: string | null;
  completedAt: string | null;
  createdAt: string;
  items?: SaleItem[];
  payments?: SalePayment[];
}

export interface WaiterSummary {
  id: string;
  fullName: string;
  staffCode: string | null;
  phone: string | null;
  notes: string | null;
  isActive: boolean;
  outstandingBalance: number;
  openTabCount: number;
  totalTaken: number;
  totalSettled: number;
  createdAt: string;
}

export interface WaiterTab {
  id: string;
  waiterId: string;
  waiterName?: string;
  saleId: string;
  receiptNumber: string;
  tableLabel: string | null;
  totalAmount: number;
  settledAmount: number;
  outstandingAmount: number;
  status: 'open' | 'partial' | 'settled' | 'voided';
  openedByName: string;
  openedAt: string;
  settledAt: string | null;
  items: Array<{
    id: string;
    productId: string;
    productName: string;
    sellingUnit: SellingUnit;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
}

export interface WaiterSettlement {
  id: string;
  waiterId: string;
  tabId: string;
  saleId: string;
  receiptNumber: string;
  amount: number;
  paymentMethod: PaymentMethod;
  referenceCode: string | null;
  notes: string | null;
  recordedByName: string;
  settledAt: string;
}

export interface CashierShift {
  id: string;
  shiftCode: string;
  cashierId: string;
  cashierName: string;
  status: 'open' | 'closed' | 'reconciled';
  openingCash: number;
  expectedCash: number;
  closingCash: number | null;
  cashVariance: number | null;
  totalCashSales: number;
  totalMpesaSales: number;
  totalCardSales: number;
  totalExpenses: number;
  totalWithdrawals: number;
  notes: string | null;
  openedAt: string;
  closedAt: string | null;
  approvalStatus?: 'pending' | 'approved' | 'flagged' | null;
  reviewNotes?: string | null;
  reviewedByName?: string | null;
}

export interface ExpenseRecord {
  id: string;
  categoryId: string | null;
  categoryName: string | null;
  shiftId: string | null;
  supplierId: string | null;
  supplierName: string | null;
  expenseType: ExpenseType;
  title: string;
  amount: number;
  paymentMethod: ExpensePaymentMethod;
  referenceNumber: string | null;
  expenseDate: string;
  notes: string | null;
  recordedByName: string;
  createdAt: string;
}

export interface DashboardMetrics {
  todaySalesCount: number;
  todayRevenue: number;
  totalRevenue: number;
  cashSales: number;
  mpesaSales: number;
  cardSales: number;
  totalExpenses: number;
  netSales: number;
  grossProfit: number;
  estimatedNetProfit: number;
  productsSold: number;
  lowStockCount: number;
  outstandingWaiterBalance: number;
  activeShiftsCount: number;
  salesOverTime: Array<{ date: string; revenue: number; expenses: number; transactions: number }>;
  salesByPayment: Array<{ method: string; amount: number }>;
  bestSellingProducts: Array<{ productName: string; quantity: number; revenue: number }>;
  salesByCategory: Array<{ categoryName: string; revenue: number }>;
  lowStockProducts: Array<{ id: string; name: string; currentStock: number; reorderLevel: number; stockUnit: string }>;
}

export interface BusinessSettings {
  businessName: string;
  tagline: string | null;
  logoUrl: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  location: string | null;
  taxPin: string | null;
  currencyCode: string;
  currencySymbol: string;
  taxEnabled: boolean;
  taxRatePercent: number;
  pricesIncludeTax: boolean;
  timezone: string;
}

export interface ReceiptSettings {
  headerText: string | null;
  footerText: string | null;
  showLogo: boolean;
  showCashierName: boolean;
  showWaiterName: boolean;
  showTaxBreakdown: boolean;
  showBarcode: boolean;
  receiptPrefix: string;
  paperWidthMm: number;
}

export interface AuditLogEntry {
  id: string;
  userId: string | null;
  userEmail: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  ipAddress: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}
