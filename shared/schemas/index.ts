import { z } from 'zod';
import {
  ROLE_CODES,
  SELLING_UNITS,
  PAYMENT_METHODS,
  EXPENSE_PAYMENT_METHODS,
  EXPENSE_TYPES,
  ADJUSTMENT_TYPES,
} from '../constants/index.ts';

export const loginSchema = z.object({
  identifier: z.string().trim().min(2, 'Enter your email or username'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

export const claimAdminSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  email: z.string().trim().email('Valid email is required').max(255),
  username: z.string().trim().min(3, 'Username must be at least 3 characters').max(60).regex(/^[a-zA-Z0-9._-]+$/, 'Only letters, numbers, dots, underscores, and hyphens'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  confirmPassword: z.string(),
}).refine((d) => d.password === d.confirmPassword, {
  message: 'Passwords do not match',
  path: ['confirmPassword'],
});

export const createUserSchema = z.object({
  email: z.string().trim().email('Valid email required'),
  username: z.string().trim().min(3).max(60).regex(/^[a-zA-Z0-9._-]+$/),
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(40).optional().or(z.literal('')),
  roleCode: z.enum(ROLE_CODES),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

export const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(40).optional().nullable(),
  roleCode: z.enum(ROLE_CODES).optional(),
  isActive: z.boolean().optional(),
  newPassword: z.string().min(8).max(128).optional().or(z.literal('')),
});

export const productSchema = z.object({
  name: z.string().trim().min(2, 'Product name is required').max(160),
  categoryId: z.string().uuid().optional().nullable().or(z.literal('')),
  brandId: z.string().uuid().optional().nullable().or(z.literal('')),
  sku: z.string().trim().max(80).optional().nullable().or(z.literal('')),
  barcode: z.string().trim().max(80).optional().nullable().or(z.literal('')),
  description: z.string().trim().max(500).optional().nullable().or(z.literal('')),
  stockUnit: z.string().trim().min(1).max(32).default('bottle'),
  bottleSizeLabel: z.string().trim().max(40).optional().nullable().or(z.literal('')),
  bottleVolumeMl: z.coerce.number().positive().optional().nullable(),
  allowShotSales: z.boolean().default(false),
  shotVolumeMl: z.coerce.number().positive().optional().nullable(),
  wastagePercent: z.coerce.number().min(0).max(49.99).default(0),
  shotSellingPrice: z.coerce.number().min(0).optional().nullable(),
  purchasePrice: z.coerce.number().min(0, 'Purchase price cannot be negative'),
  sellingPrice: z.coerce.number().min(0, 'Selling price cannot be negative'),
  reorderLevel: z.coerce.number().min(0).default(5),
  imageUrl: z.string().trim().max(500).optional().nullable().or(z.literal('')),
  isActive: z.boolean().default(true),
  initialStock: z.coerce.number().min(0).default(0),
}).superRefine((val, ctx) => {
  if (val.allowShotSales) {
    if (!val.bottleVolumeMl || val.bottleVolumeMl <= 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Bottle volume (ml) is required for shot sales', path: ['bottleVolumeMl'] });
    }
    if (!val.shotVolumeMl || val.shotVolumeMl <= 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Shot volume (ml) is required for shot sales', path: ['shotVolumeMl'] });
    }
    if (val.shotSellingPrice === null || val.shotSellingPrice === undefined || val.shotSellingPrice <= 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Shot selling price is required', path: ['shotSellingPrice'] });
    }
  }
});

export const receiveStockSchema = z.object({
  supplierId: z.string().uuid().optional().nullable().or(z.literal('')),
  referenceNumber: z.string().trim().min(2, 'Reference number is required').max(80),
  invoiceNumber: z.string().trim().max(80).optional().or(z.literal('')),
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date'),
  paymentStatus: z.enum(['paid', 'partial', 'unpaid']).default('paid'),
  notes: z.string().trim().max(500).optional().or(z.literal('')),
  items: z.array(z.object({
    productId: z.string().uuid(),
    quantity: z.coerce.number().positive('Quantity must be greater than 0'),
    unitCost: z.coerce.number().min(0, 'Unit cost cannot be negative'),
    batchCode: z.string().trim().max(80).optional().or(z.literal('')),
    expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal('')),
  })).min(1, 'Add at least one item to receive'),
});

export const adjustStockSchema = z.object({
  productId: z.string().uuid(),
  adjustmentType: z.enum(ADJUSTMENT_TYPES),
  quantityDelta: z.coerce.number().refine((v) => v !== 0, 'Adjustment quantity cannot be zero'),
  reason: z.string().trim().min(3, 'Provide a clear reason for this adjustment').max(500),
});

export const saleItemInputSchema = z.object({
  productId: z.string().uuid(),
  sellingUnit: z.enum(SELLING_UNITS),
  quantity: z.coerce.number().positive(),
  lineDiscount: z.coerce.number().min(0).default(0),
});

export const salePaymentInputSchema = z.object({
  paymentMethod: z.enum(PAYMENT_METHODS),
  amount: z.coerce.number().positive(),
  referenceCode: z.string().trim().max(120).optional().nullable().or(z.literal('')),
});

export const createSaleSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(120),
  saleType: z.enum(['direct', 'waiter_tab']).default('direct'),
  waiterId: z.string().uuid().optional().nullable().or(z.literal('')),
  customerName: z.string().trim().max(120).optional().or(z.literal('')),
  tableLabel: z.string().trim().max(40).optional().or(z.literal('')),
  discountType: z.enum(['fixed', 'percent']).optional(),
  discountValue: z.coerce.number().min(0).default(0),
  discountReason: z.string().trim().max(240).optional().or(z.literal('')),
  notes: z.string().trim().max(500).optional().or(z.literal('')),
  items: z.array(saleItemInputSchema).min(1, 'Cart cannot be empty'),
  payments: z.array(salePaymentInputSchema).default([]),
});

export const refundSaleSchema = z.object({
  refundAmount: z.coerce.number().positive(),
  paymentMethod: z.enum(PAYMENT_METHODS),
  reason: z.string().trim().min(3, 'Refund reason is required').max(400),
  restockItems: z.boolean().default(true),
  referenceCode: z.string().trim().max(120).optional().or(z.literal('')),
});

export const voidSaleSchema = z.object({
  reason: z.string().trim().min(3, 'Void reason is required').max(400),
  restockItems: z.boolean().default(true),
});

export const waiterSchema = z.object({
  fullName: z.string().trim().min(2, 'Waiter name is required').max(120),
  staffCode: z.string().trim().max(40).optional().nullable().or(z.literal('')),
  phone: z.string().trim().max(40).optional().nullable().or(z.literal('')),
  notes: z.string().trim().max(400).optional().nullable().or(z.literal('')),
  isActive: z.boolean().default(true),
});

export const waiterSettlementSchema = z.object({
  tabId: z.string().uuid(),
  amount: z.coerce.number().positive('Settlement amount must be positive'),
  paymentMethod: z.enum(PAYMENT_METHODS),
  referenceCode: z.string().trim().max(120).optional().or(z.literal('')),
  notes: z.string().trim().max(300).optional().or(z.literal('')),
});

export const openShiftSchema = z.object({
  openingCash: z.coerce.number().min(0, 'Opening cash cannot be negative'),
  notes: z.string().trim().max(400).optional().or(z.literal('')),
});

export const closeShiftSchema = z.object({
  closingCash: z.coerce.number().min(0, 'Closing cash cannot be negative'),
  notes: z.string().trim().max(400).optional().or(z.literal('')),
});

export const shiftMovementSchema = z.object({
  movementType: z.enum(['cash_in', 'expense', 'withdrawal', 'float_topup']),
  amount: z.coerce.number().positive(),
  description: z.string().trim().min(2).max(300),
});

export const reconcileShiftSchema = z.object({
  approvalStatus: z.enum(['approved', 'flagged']),
  reviewNotes: z.string().trim().max(500).optional().or(z.literal('')),
});

export const expenseSchema = z.object({
  categoryId: z.string().uuid().optional().nullable().or(z.literal('')),
  supplierId: z.string().uuid().optional().nullable().or(z.literal('')),
  expenseType: z.enum(EXPENSE_TYPES).default('operating'),
  title: z.string().trim().min(2, 'Title is required').max(160),
  amount: z.coerce.number().positive('Amount must be greater than zero'),
  paymentMethod: z.enum(EXPENSE_PAYMENT_METHODS),
  referenceNumber: z.string().trim().max(80).optional().or(z.literal('')),
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  notes: z.string().trim().max(500).optional().or(z.literal('')),
  deductFromShift: z.boolean().default(false),
});

export const businessSettingsSchema = z.object({
  businessName: z.string().trim().min(2).max(160),
  tagline: z.string().trim().max(200).optional().nullable(),
  logoUrl: z.string().trim().max(500).optional().nullable(),
  contactPhone: z.string().trim().max(40).optional().nullable(),
  contactEmail: z.string().trim().email().optional().nullable().or(z.literal('')),
  location: z.string().trim().max(300).optional().nullable(),
  taxPin: z.string().trim().max(60).optional().nullable(),
  currencyCode: z.string().trim().min(3).max(8).default('KES'),
  currencySymbol: z.string().trim().min(1).max(8).default('KES'),
  taxEnabled: z.boolean().default(false),
  taxRatePercent: z.coerce.number().min(0).max(100).default(0),
  pricesIncludeTax: z.boolean().default(true),
  timezone: z.string().trim().min(2).max(64).default('Africa/Nairobi'),
});

export const receiptSettingsSchema = z.object({
  headerText: z.string().trim().max(400).optional().nullable(),
  footerText: z.string().trim().max(400).optional().nullable(),
  showLogo: z.boolean().default(true),
  showCashierName: z.boolean().default(true),
  showWaiterName: z.boolean().default(true),
  showTaxBreakdown: z.boolean().default(true),
  showBarcode: z.boolean().default(false),
  receiptPrefix: z.string().trim().min(1).max(16).default('GI'),
  paperWidthMm: z.coerce.number().refine((v) => v === 58 || v === 80, 'Paper width must be 58 or 80mm'),
});
