export const ROLE_CODES = ['SUPER_ADMIN', 'ADMIN_1', 'ADMIN_2', 'CASHIER'] as const;
export type RoleCode = (typeof ROLE_CODES)[number];

export const SELLING_UNITS = ['bottle', 'shot', 'glass', 'pack', 'unit'] as const;
export type SellingUnit = (typeof SELLING_UNITS)[number];

export const PAYMENT_METHODS = ['cash', 'mpesa', 'card'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const EXPENSE_PAYMENT_METHODS = ['cash', 'mpesa', 'card', 'bank_transfer'] as const;
export type ExpensePaymentMethod = (typeof EXPENSE_PAYMENT_METHODS)[number];

export const EXPENSE_TYPES = [
  'operating',
  'supplier_payment',
  'withdrawal',
  'utilities',
  'wages',
  'other',
] as const;
export type ExpenseType = (typeof EXPENSE_TYPES)[number];

export const ADJUSTMENT_TYPES = [
  'count_correction',
  'wastage',
  'breakage',
  'spillage',
  'expired',
  'complimentary',
  'opening_balance',
  'other',
] as const;
export type AdjustmentType = (typeof ADJUSTMENT_TYPES)[number];

export const DEFAULT_CURRENCY = 'KES';
export const SUPABASE_PROJECT_REF = 'wjrrcvljhkciuzgmdxck';

export interface ShotConversionResult {
  theoreticalShots: number;
  saleableShots: number;
  bottlesPerShot: number;
  costPerShot: number;
}

/**
 * Calculates theoretical & wastage-adjusted saleable shots per bottle and exact bottle stock fraction deducted per shot.
 * Example: 750ml bottle, 30ml shot, 0% wastage -> 25 theoretical shots, 25 saleable shots, 0.04 bottles deducted per shot.
 * With 8% wastage -> 25 theoretical shots, 23 saleable shots, 1/23 bottles deducted per shot so cost & stock remain exact.
 */
export function calculateShotConversion(
  bottleVolumeMl: number,
  shotVolumeMl: number,
  wastagePercent = 0,
  bottlePurchasePrice = 0,
): ShotConversionResult {
  if (!Number.isFinite(bottleVolumeMl) || bottleVolumeMl <= 0) {
    throw new Error('Bottle volume must be greater than zero');
  }
  if (!Number.isFinite(shotVolumeMl) || shotVolumeMl <= 0) {
    throw new Error('Shot volume must be greater than zero');
  }
  if (!Number.isFinite(wastagePercent) || wastagePercent < 0 || wastagePercent >= 50) {
    throw new Error('Wastage percent must be between 0 and 49.99');
  }
  const theoreticalShots = bottleVolumeMl / shotVolumeMl;
  const saleableShots = Math.max(0.0001, theoreticalShots * (1 - wastagePercent / 100));
  const bottlesPerShot = 1 / saleableShots;
  const costPerShot = bottlePurchasePrice * bottlesPerShot;
  return {
    theoreticalShots: roundTo(theoreticalShots, 4),
    saleableShots: roundTo(saleableShots, 4),
    bottlesPerShot: roundTo(bottlesPerShot, 6),
    costPerShot: roundTo(costPerShot, 2),
  };
}

export function roundTo(value: number, decimals = 2): number {
  const factor = Math.pow(10, decimals);
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function formatKES(amount: number | string | null | undefined): string {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return 'KES 0.00';
  return `KES ${num.toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatStock(quantity: number | string | null | undefined, unit = 'btl'): string {
  const num = Number(quantity ?? 0);
  if (!Number.isFinite(num)) return `0 ${unit}`;
  const formatted = Number.isInteger(num) ? String(num) : num.toFixed(2).replace(/\.?0+$/, '');
  return `${formatted} ${unit}`;
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-KE', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateOnly(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-KE', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}
