import React, { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Search, Plus, Minus, Trash2, ShoppingBag } from 'lucide-react';
import { toast } from 'sonner';
import { Link } from 'react-router-dom';
import { api, ApiError } from '@/src/lib/api';
import { formatKES, formatStock, roundTo } from '@/shared/constants/index.ts';
import type { Product, Category, WaiterSummary, CashierShift, Sale } from '@/shared/types/index.ts';
import type { PaymentMethod, SellingUnit } from '@/shared/constants/index.ts';
import { Button } from '@/src/components/ui/button';
import { Input, Select } from '@/src/components/ui/input';
import { Label } from '@/src/components/ui/primitives';
import { EmptyState } from '@/src/components/layout/PageHeader';
import { ReceiptDialog } from '@/src/components/pos/ReceiptDialog';
import { useAuth } from '@/src/context/AuthContext';

interface CartItem {
  key: string;
  productId: string;
  name: string;
  sellingUnit: SellingUnit;
  unitPrice: number;
  quantity: number;
  maxStock: number;
  saleableShotsPerBottle: number | null;
}

interface PaymentEntry {
  paymentMethod: PaymentMethod;
  amount: string;
  referenceCode: string;
}

function makeIdempotencyKey() {
  return `sale-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function PosPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();

  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [saleType, setSaleType] = useState<'direct' | 'waiter_tab'>('direct');
  const [waiterId, setWaiterId] = useState('');
  const [tableLabel, setTableLabel] = useState('');
  const [discountType, setDiscountType] = useState<'fixed' | 'percent'>('fixed');
  const [discountValue, setDiscountValue] = useState('');
  const [payments, setPayments] = useState<PaymentEntry[]>([
    { paymentMethod: 'cash', amount: '', referenceCode: '' },
  ]);
  const [idempotencyKey, setIdempotencyKey] = useState(makeIdempotencyKey);
  const [receiptSale, setReceiptSale] = useState<Sale | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);

  const productsQuery = useQuery({
    queryKey: ['products', 'pos'],
    queryFn: () => api.get<Product[]>('/api/products?activeOnly=true'),
  });
  const categoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: () => api.get<Category[]>('/api/categories'),
  });
  const waitersQuery = useQuery({
    queryKey: ['waiters', 'active'],
    queryFn: () => api.get<WaiterSummary[]>('/api/waiters?activeOnly=true'),
  });
  const shiftQuery = useQuery({
    queryKey: ['shift-current'],
    queryFn: () => api.get<CashierShift | null>('/api/shifts/current'),
  });

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (productsQuery.data ?? []).filter((p) => {
      if (categoryId && p.categoryId !== categoryId) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.sku ?? '').toLowerCase().includes(q) ||
        (p.barcode ?? '').toLowerCase().includes(q)
      );
    });
  }, [productsQuery.data, categoryId, search]);

  function addToCart(product: Product, unit: SellingUnit) {
    if (product.currentStock <= 0) {
      toast.error(`${product.name} is out of stock.`);
      return;
    }
    const unitPrice = unit === 'shot' && product.shotSellingPrice !== null
      ? product.shotSellingPrice
      : product.sellingPrice;
    const key = `${product.id}:${unit}`;

    setCart((prev) => {
      const existing = prev.find((i) => i.key === key);
      if (existing) {
        return prev.map((i) => (i.key === key ? { ...i, quantity: i.quantity + 1 } : i));
      }
      return [
        ...prev,
        {
          key,
          productId: product.id,
          name: product.name,
          sellingUnit: unit,
          unitPrice,
          quantity: 1,
          maxStock: product.currentStock,
          saleableShotsPerBottle: product.saleableShotsPerBottle,
        },
      ];
    });
  }

  function updateQty(key: string, delta: number) {
    setCart((prev) =>
      prev
        .map((i) => (i.key === key ? { ...i, quantity: Math.max(0, i.quantity + delta) } : i))
        .filter((i) => i.quantity > 0),
    );
  }

  const subtotal = roundTo(cart.reduce((acc, item) => acc + item.unitPrice * item.quantity, 0));
  const discNum = Number(discountValue) || 0;
  const discountTotal =
    discNum > 0
      ? discountType === 'percent'
        ? roundTo((subtotal * Math.min(100, discNum)) / 100)
        : Math.min(subtotal, roundTo(discNum))
      : 0;
  const totalAmount = roundTo(Math.max(0, subtotal - discountTotal));
  const totalTendered = roundTo(
    payments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0),
  );
  const changeDue = roundTo(Math.max(0, totalTendered - totalAmount));

  const completeSaleMutation = useMutation({
    mutationFn: () => {
      const cleanPayments = payments
        .filter((p) => Number(p.amount) > 0)
        .map((p) => ({
          paymentMethod: p.paymentMethod,
          amount: Number(p.amount),
          referenceCode: p.referenceCode.trim() || null,
        }));

      return api.post<Sale>('/api/sales', {
        idempotencyKey,
        saleType,
        waiterId: waiterId || null,
        tableLabel: tableLabel.trim() || null,
        discountType: discNum > 0 ? discountType : undefined,
        discountValue: discNum,
        items: cart.map((i) => ({
          productId: i.productId,
          sellingUnit: i.sellingUnit,
          quantity: i.quantity,
          lineDiscount: 0,
        })),
        payments: cleanPayments,
      });
    },
    onSuccess: (sale) => {
      toast.success(
        sale.saleType === 'waiter_tab'
          ? `Waiter tab ${sale.receiptNumber} recorded.`
          : `Sale ${sale.receiptNumber} completed.`,
      );
      setReceiptSale(sale);
      setReceiptOpen(true);
      setCart([]);
      setDiscountValue('');
      setTableLabel('');
      setPayments([{ paymentMethod: 'cash', amount: '', referenceCode: '' }]);
      setIdempotencyKey(makeIdempotencyKey());
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['sales'] });
      void qc.invalidateQueries({ queryKey: ['waiters'] });
      void qc.invalidateQueries({ queryKey: ['shift-current'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Sale could not be completed.');
    },
  });

  function fillExactPayment() {
    setPayments([{ paymentMethod: payments[0]?.paymentMethod || 'cash', amount: String(totalAmount), referenceCode: payments[0]?.referenceCode || '' }]);
  }

  function addSplitPayment() {
    const remaining = Math.max(0, roundTo(totalAmount - totalTendered));
    const used = new Set(payments.map((p) => p.paymentMethod));
    const nextMethod: PaymentMethod = !used.has('mpesa') ? 'mpesa' : !used.has('card') ? 'card' : 'cash';
    setPayments((prev) => [...prev, { paymentMethod: nextMethod, amount: remaining > 0 ? String(remaining) : '', referenceCode: '' }]);
  }

  return (
    <div className="space-y-4">
      {/* Shift Notice */}
      {!shiftQuery.isLoading && !shiftQuery.data && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-sm text-[#92400E]">
          <span>No open cashier shift detected. Sales will still record, or open a shift to track drawer cash variance.</span>
          <Button asChild size="sm" variant="outline">
            <Link to="/shifts">Open Shift</Link>
          </Button>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12 items-start">
        {/* Catalog Column */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#94A3B8]" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search product name, SKU, or scan barcode..."
                className="pl-9 bg-white"
              />
            </div>
            <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
              <button
                type="button"
                onClick={() => setCategoryId('')}
                className={`whitespace-nowrap shrink-0 rounded-md px-3 py-2 text-xs font-medium transition-colors ${
                  categoryId === '' ? 'bg-[#0F172A] text-white' : 'bg-white border border-[#E2E6EC] text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                All
              </button>
              {(categoriesQuery.data ?? []).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategoryId(c.id)}
                  className={`whitespace-nowrap shrink-0 rounded-md px-3 py-2 text-xs font-medium transition-colors ${
                    categoryId === c.id ? 'bg-[#0F172A] text-white' : 'bg-white border border-[#E2E6EC] text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>
          </div>

          {productsQuery.isLoading ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-36 rounded-lg border border-[#E2E6EC] bg-white animate-pulse" />
              ))}
            </div>
          ) : filteredProducts.length === 0 ? (
            <EmptyState
              title="No matching products"
              description="Add active products in Inventory or adjust your search and category filter."
              action={<Button asChild variant="outline"><Link to="/inventory">Go to Inventory</Link></Button>}
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {filteredProducts.map((product) => {
                const out = product.currentStock <= 0;
                const low = !out && product.currentStock <= product.reorderLevel;
                return (
                  <div
                    key={product.id}
                    className={`flex flex-col justify-between rounded-lg border bg-white p-4 transition-colors ${
                      out ? 'border-[#E2E6EC] opacity-65' : 'border-[#E2E6EC] hover:border-[#94A3B8]'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-display text-sm font-semibold text-[#0F172A] leading-snug">
                          {product.name}
                        </h3>
                        {product.bottleSizeLabel && (
                          <span className="text-[11px] font-mono text-[#64748B] shrink-0">
                            {product.bottleSizeLabel}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-[#64748B]">
                        {product.categoryName || 'General'}
                        <span aria-hidden="true"> · </span>
                        <span className={out ? 'text-[#B91C1C] font-medium' : low ? 'text-[#B45309] font-medium' : ''}>
                          {formatStock(product.currentStock, product.stockUnit)}
                        </span>
                      </p>
                      {product.allowShotSales && product.saleableShotsPerBottle && (
                        <p className="mt-0.5 text-[11px] text-[#64748B] tabular-nums">
                          ~{Math.floor(product.currentStock * product.saleableShotsPerBottle)} shots available ({product.shotVolumeMl}ml)
                        </p>
                      )}
                    </div>

                    <div className="mt-4 flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        disabled={out}
                        className="flex-1 min-w-[100px] justify-between"
                        onClick={() => addToCart(product, product.stockUnit === 'bottle' ? 'bottle' : 'unit')}
                      >
                        <span className="capitalize">{product.stockUnit}</span>
                        <span className="font-mono tabular-nums">{formatKES(product.sellingPrice).replace('KES ', '')}</span>
                      </Button>
                      {product.allowShotSales && product.shotSellingPrice !== null && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={out}
                          className="flex-1 min-w-[96px] justify-between border-[#B45309]/40 text-[#92400E] hover:bg-[#FEF3C7]"
                          onClick={() => addToCart(product, 'shot')}
                        >
                          <span>Shot</span>
                          <span className="font-mono tabular-nums">{formatKES(product.shotSellingPrice).replace('KES ', '')}</span>
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Cart & Checkout Column */}
        <div className="lg:col-span-5 xl:col-span-4 rounded-lg border border-[#E2E6EC] bg-white lg:sticky lg:top-20">
          <div className="flex items-center justify-between px-4 py-3.5 border-b border-[#E2E6EC]">
            <div className="flex items-center gap-2">
              <ShoppingBag className="h-4 w-4 text-[#0F172A]" />
              <h2 className="font-display text-base font-semibold text-[#0F172A]">Current Order</h2>
            </div>
            {cart.length > 0 && (
              <button
                type="button"
                className="text-xs font-medium text-[#B91C1C] hover:underline"
                onClick={() => setCart([])}
              >
                Clear
              </button>
            )}
          </div>

          <div className="p-4 space-y-4">
            {/* Direct Sale vs Waiter Tab */}
            <div className="grid grid-cols-2 gap-1 rounded-md bg-[#F1F5F9] p-1">
              <button
                type="button"
                onClick={() => setSaleType('direct')}
                className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  saleType === 'direct' ? 'bg-white text-[#0F172A] shadow-sm' : 'text-[#475569]'
                }`}
              >
                Direct Payment
              </button>
              <button
                type="button"
                onClick={() => setSaleType('waiter_tab')}
                className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  saleType === 'waiter_tab' ? 'bg-white text-[#0F172A] shadow-sm' : 'text-[#475569]'
                }`}
              >
                Waiter Tab
              </button>
            </div>

            {/* Waiter / Table Assignment */}
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor="pos-waiter">{saleType === 'waiter_tab' ? 'Waiter (Required)' : 'Waiter (Optional)'}</Label>
                <Select id="pos-waiter" value={waiterId} onChange={(e) => setWaiterId(e.target.value)}>
                  <option value="">Select waiter</option>
                  {(waitersQuery.data ?? []).map((w) => (
                    <option key={w.id} value={w.id}>{w.fullName}</option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="pos-table">Table / Zone</Label>
                <Input id="pos-table" value={tableLabel} onChange={(e) => setTableLabel(e.target.value)} placeholder="e.g. Lounge 4" />
              </div>
            </div>

            {/* Cart Lines */}
            {cart.length === 0 ? (
              <div className="rounded-md border border-dashed border-[#CBD5E1] py-8 text-center text-xs text-[#64748B]">
                Select products on the left to build an order.
              </div>
            ) : (
              <div className="max-h-60 overflow-y-auto divide-y divide-[#E2E6EC] border-y border-[#E2E6EC]">
                {cart.map((item) => (
                  <div key={item.key} className="flex items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[#0F172A]">{item.name}</p>
                      <p className="text-xs text-[#64748B] capitalize tabular-nums">
                        {item.sellingUnit} · {formatKES(item.unitPrice)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        aria-label="Decrease quantity"
                        className="h-7 w-7 rounded border border-[#E2E6EC] flex items-center justify-center hover:bg-[#F1F5F9]"
                        onClick={() => updateQty(item.key, -1)}
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="w-7 text-center font-mono text-xs font-medium tabular-nums">{item.quantity}</span>
                      <button
                        type="button"
                        aria-label="Increase quantity"
                        className="h-7 w-7 rounded border border-[#E2E6EC] flex items-center justify-center hover:bg-[#F1F5F9]"
                        onClick={() => updateQty(item.key, 1)}
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        aria-label="Remove item"
                        className="h-7 w-7 rounded flex items-center justify-center text-[#94A3B8] hover:text-[#B91C1C]"
                        onClick={() => updateQty(item.key, -item.quantity)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Discount */}
            {hasPermission('pos.discount') && cart.length > 0 && (
              <div className="grid grid-cols-3 gap-2">
                <Select value={discountType} onChange={(e) => setDiscountType(e.target.value as 'fixed' | 'percent')}>
                  <option value="fixed">KES Off</option>
                  <option value="percent">% Off</option>
                </Select>
                <Input
                  type="number"
                  min="0"
                  step="any"
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  placeholder="Discount"
                  className="col-span-2 font-mono tabular-nums"
                />
              </div>
            )}

            {/* Totals */}
            <div className="space-y-1.5 text-sm tabular-nums pt-1">
              <div className="flex justify-between text-[#64748B]">
                <span>Subtotal</span>
                <span className="font-mono">{formatKES(subtotal)}</span>
              </div>
              {discountTotal > 0 && (
                <div className="flex justify-between text-[#B45309]">
                  <span>Discount</span>
                  <span className="font-mono">-{formatKES(discountTotal)}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-semibold text-[#0F172A] pt-1.5 border-t border-[#E2E6EC]">
                <span>Total Due</span>
                <span className="font-mono">{formatKES(totalAmount)}</span>
              </div>
            </div>

            {/* Split Payments */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <Label>{saleType === 'waiter_tab' ? 'Deposit Now (Optional)' : 'Payment Breakdown'}</Label>
                <div className="flex items-center gap-3 text-xs">
                  {totalAmount > 0 && (
                    <button type="button" className="text-[#B45309] font-medium hover:underline" onClick={fillExactPayment}>
                      Exact Amount
                    </button>
                  )}
                  <button type="button" className="text-[#0F172A] font-medium hover:underline" onClick={addSplitPayment}>
                    + Split
                  </button>
                </div>
              </div>

              {payments.map((p, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2">
                  <Select
                    className="col-span-4"
                    value={p.paymentMethod}
                    onChange={(e) =>
                      setPayments((prev) => prev.map((row, i) => (i === idx ? { ...row, paymentMethod: e.target.value as PaymentMethod } : row)))
                    }
                  >
                    <option value="cash">Cash</option>
                    <option value="mpesa">M-Pesa</option>
                    <option value="card">Card</option>
                  </Select>
                  <Input
                    className="col-span-4 font-mono tabular-nums"
                    type="number"
                    min="0"
                    step="any"
                    placeholder="Amount"
                    value={p.amount}
                    onChange={(e) =>
                      setPayments((prev) => prev.map((row, i) => (i === idx ? { ...row, amount: e.target.value } : row)))
                    }
                  />
                  <Input
                    className={payments.length > 1 ? 'col-span-3' : 'col-span-4'}
                    placeholder={p.paymentMethod === 'mpesa' ? 'Ref code' : 'Note'}
                    value={p.referenceCode}
                    onChange={(e) =>
                      setPayments((prev) => prev.map((row, i) => (i === idx ? { ...row, referenceCode: e.target.value } : row)))
                    }
                  />
                  {payments.length > 1 && (
                    <button
                      type="button"
                      className="col-span-1 flex items-center justify-center text-[#94A3B8] hover:text-[#B91C1C]"
                      onClick={() => setPayments((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}

              {totalTendered > 0 && saleType === 'direct' && (
                <div className="flex justify-between text-xs pt-1 tabular-nums">
                  <span className="text-[#64748B]">Tendered: {formatKES(totalTendered)}</span>
                  <span className={changeDue > 0 ? 'font-medium text-[#15803D]' : 'text-[#64748B]'}>
                    Change: {formatKES(changeDue)}
                  </span>
                </div>
              )}
            </div>

            <Button
              variant="amber"
              size="lg"
              className="w-full"
              disabled={
                cart.length === 0 ||
                completeSaleMutation.isPending ||
                (saleType === 'waiter_tab' && !waiterId) ||
                (saleType === 'direct' && totalTendered < totalAmount - 0.01)
              }
              onClick={() => completeSaleMutation.mutate()}
            >
              {completeSaleMutation.isPending
                ? 'Processing...'
                : saleType === 'waiter_tab'
                  ? `Record Waiter Tab · ${formatKES(totalAmount)}`
                  : `Complete Sale · ${formatKES(totalAmount)}`}
            </Button>
          </div>
        </div>
      </div>

      <ReceiptDialog sale={receiptSale} open={receiptOpen} onOpenChange={setReceiptOpen} />
    </div>
  );
}
