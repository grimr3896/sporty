import React, { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Upload, ArrowDownToLine, SlidersHorizontal, Search } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError } from '@/src/lib/api';
import { calculateShotConversion, formatKES, formatStock, formatDateTime, ADJUSTMENT_TYPES } from '@/shared/constants/index.ts';
import type { Product, Category, Brand, Supplier, StockMovement } from '@/shared/types/index.ts';
import { PageHeader, EmptyState, TableSkeleton } from '@/src/components/layout/PageHeader';
import { Button } from '@/src/components/ui/button';
import { Input, Select, Textarea } from '@/src/components/ui/input';
import { Label, Switch, Tabs, TabsList, TabsTrigger, TabsContent } from '@/src/components/ui/primitives';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/src/components/ui/dialog';
import { useAuth } from '@/src/context/AuthContext';

interface InventoryValuation {
  totalProducts: number;
  activeProducts: number;
  lowStockCount: number;
  outOfStockCount: number;
  costValuation: number;
  retailValuation: number;
  potentialGrossMargin: number;
}

const emptyProductForm = {
  id: '',
  name: '',
  categoryId: '',
  brandId: '',
  sku: '',
  barcode: '',
  stockUnit: 'bottle',
  bottleSizeLabel: '750ml',
  bottleVolumeMl: '750',
  allowShotSales: false,
  shotVolumeMl: '30',
  wastagePercent: '0',
  shotSellingPrice: '',
  purchasePrice: '',
  sellingPrice: '',
  reorderLevel: '5',
  initialStock: '0',
  isActive: true,
};

export function InventoryPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();

  const [search, setSearch] = useState('');
  const [productOpen, setProductOpen] = useState(false);
  const [form, setForm] = useState(emptyProductForm);

  const [receiveOpen, setReceiveOpen] = useState(false);
  const [receiveForm, setReceiveForm] = useState({
    supplierId: '',
    referenceNumber: '',
    purchaseDate: new Date().toISOString().slice(0, 10),
    paymentStatus: 'paid',
    productId: '',
    quantity: '',
    unitCost: '',
    notes: '',
  });

  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustForm, setAdjustForm] = useState({
    productId: '',
    adjustmentType: 'count_correction',
    quantityDelta: '',
    reason: '',
  });

  const [csvOpen, setCsvOpen] = useState(false);
  const [csvText, setCsvText] = useState('');

  const [newCategoryName, setNewCategoryName] = useState('');
  const [newBrandName, setNewBrandName] = useState('');
  const [newSupplier, setNewSupplier] = useState({ name: '', contactPerson: '', phone: '', email: '' });

  const productsQuery = useQuery({ queryKey: ['products'], queryFn: () => api.get<Product[]>('/api/products') });
  const categoriesQuery = useQuery({ queryKey: ['categories'], queryFn: () => api.get<Category[]>('/api/categories') });
  const brandsQuery = useQuery({ queryKey: ['brands'], queryFn: () => api.get<Brand[]>('/api/brands') });
  const suppliersQuery = useQuery({ queryKey: ['suppliers'], queryFn: () => api.get<Supplier[]>('/api/suppliers') });
  const valuationQuery = useQuery({ queryKey: ['inventory-valuation'], queryFn: () => api.get<InventoryValuation>('/api/inventory') });
  const movementsQuery = useQuery({ queryKey: ['inventory-movements'], queryFn: () => api.get<StockMovement[]>('/api/inventory/movements') });

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (productsQuery.data ?? []).filter((p) => {
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || (p.sku ?? '').toLowerCase().includes(q) || (p.barcode ?? '').toLowerCase().includes(q);
    });
  }, [productsQuery.data, search]);

  const shotPreview = useMemo(() => {
    if (!form.allowShotSales) return null;
    try {
      return calculateShotConversion(
        Number(form.bottleVolumeMl),
        Number(form.shotVolumeMl),
        Number(form.wastagePercent || 0),
        Number(form.purchasePrice || 0),
      );
    } catch {
      return null;
    }
  }, [form.allowShotSales, form.bottleVolumeMl, form.shotVolumeMl, form.wastagePercent, form.purchasePrice]);

  function invalidateAll() {
    void qc.invalidateQueries({ queryKey: ['products'] });
    void qc.invalidateQueries({ queryKey: ['inventory-valuation'] });
    void qc.invalidateQueries({ queryKey: ['inventory-movements'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
  }

  const saveProductMutation = useMutation({
    mutationFn: () => {
      const payload = {
        name: form.name,
        categoryId: form.categoryId || null,
        brandId: form.brandId || null,
        sku: form.sku || null,
        barcode: form.barcode || null,
        stockUnit: form.stockUnit,
        bottleSizeLabel: form.bottleSizeLabel || null,
        bottleVolumeMl: form.bottleVolumeMl ? Number(form.bottleVolumeMl) : null,
        allowShotSales: form.allowShotSales,
        shotVolumeMl: form.allowShotSales ? Number(form.shotVolumeMl) : null,
        wastagePercent: Number(form.wastagePercent || 0),
        shotSellingPrice: form.allowShotSales && form.shotSellingPrice ? Number(form.shotSellingPrice) : null,
        purchasePrice: Number(form.purchasePrice),
        sellingPrice: Number(form.sellingPrice),
        reorderLevel: Number(form.reorderLevel || 5),
        initialStock: Number(form.initialStock || 0),
        isActive: form.isActive,
      };
      return form.id ? api.put(`/api/products/${form.id}`, payload) : api.post('/api/products', payload);
    },
    onSuccess: () => {
      toast.success(form.id ? 'Product updated.' : 'Product created.');
      setProductOpen(false);
      setForm(emptyProductForm);
      invalidateAll();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Failed to save product.'),
  });

  const receiveMutation = useMutation({
    mutationFn: () =>
      api.post('/api/inventory/receive', {
        supplierId: receiveForm.supplierId || null,
        referenceNumber: receiveForm.referenceNumber,
        purchaseDate: receiveForm.purchaseDate,
        paymentStatus: receiveForm.paymentStatus,
        notes: receiveForm.notes,
        items: [{ productId: receiveForm.productId, quantity: Number(receiveForm.quantity), unitCost: Number(receiveForm.unitCost) }],
      }),
    onSuccess: () => {
      toast.success('Stock received and movement recorded.');
      setReceiveOpen(false);
      setReceiveForm({ ...receiveForm, referenceNumber: '', productId: '', quantity: '', unitCost: '', notes: '' });
      invalidateAll();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Failed to receive stock.'),
  });

  const adjustMutation = useMutation({
    mutationFn: () =>
      api.post('/api/inventory/adjust', {
        productId: adjustForm.productId,
        adjustmentType: adjustForm.adjustmentType,
        quantityDelta: Number(adjustForm.quantityDelta),
        reason: adjustForm.reason,
      }),
    onSuccess: () => {
      toast.success('Stock adjusted.');
      setAdjustOpen(false);
      setAdjustForm({ productId: '', adjustmentType: 'count_correction', quantityDelta: '', reason: '' });
      invalidateAll();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Adjustment failed.'),
  });

  const importCsvMutation = useMutation({
    mutationFn: () => {
      const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length < 2) throw new Error('Provide a header row and at least one product row.');
      const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
      const rows = lines.slice(1).map((line) => {
        const cols = line.split(',').map((c) => c.trim());
        const get = (name: string) => {
          const i = headers.indexOf(name);
          return i >= 0 ? cols[i] ?? '' : '';
        };
        return {
          name: get('name'),
          sku: get('sku') || null,
          barcode: get('barcode') || null,
          stockUnit: get('stockunit') || 'bottle',
          bottleSizeLabel: get('bottlesize') || null,
          purchasePrice: Number(get('purchaseprice') || 0),
          sellingPrice: Number(get('sellingprice') || 0),
          initialStock: Number(get('initialstock') || 0),
          reorderLevel: Number(get('reorderlevel') || 5),
          allowShotSales: get('allowshotsales') === 'true',
          bottleVolumeMl: get('bottlevolumeml') ? Number(get('bottlevolumeml')) : null,
          shotVolumeMl: get('shotvolumeml') ? Number(get('shotvolumeml')) : null,
          shotSellingPrice: get('shotsellingprice') ? Number(get('shotsellingprice')) : null,
          wastagePercent: Number(get('wastagepercent') || 0),
        };
      });
      return api.post<{ imported: number; failed: number }>('/api/products/import', { rows });
    },
    onSuccess: (res) => {
      toast.success(`Imported ${res.imported} products${res.failed ? ` (${res.failed} failed)` : ''}.`);
      setCsvOpen(false);
      setCsvText('');
      invalidateAll();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'CSV import failed.'),
  });

  const addCategory = useMutation({
    mutationFn: () => api.post('/api/categories', { name: newCategoryName }),
    onSuccess: () => {
      setNewCategoryName('');
      toast.success('Category added.');
      void qc.invalidateQueries({ queryKey: ['categories'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Failed to add category.'),
  });

  const addBrand = useMutation({
    mutationFn: () => api.post('/api/brands', { name: newBrandName }),
    onSuccess: () => {
      setNewBrandName('');
      toast.success('Brand added.');
      void qc.invalidateQueries({ queryKey: ['brands'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Failed to add brand.'),
  });

  const addSupplier = useMutation({
    mutationFn: () => api.post('/api/suppliers', newSupplier),
    onSuccess: () => {
      setNewSupplier({ name: '', contactPerson: '', phone: '', email: '' });
      toast.success('Supplier added.');
      void qc.invalidateQueries({ queryKey: ['suppliers'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Failed to add supplier.'),
  });

  function openEdit(p: Product) {
    setForm({
      id: p.id,
      name: p.name,
      categoryId: p.categoryId || '',
      brandId: p.brandId || '',
      sku: p.sku || '',
      barcode: p.barcode || '',
      stockUnit: p.stockUnit,
      bottleSizeLabel: p.bottleSizeLabel || '',
      bottleVolumeMl: p.bottleVolumeMl ? String(p.bottleVolumeMl) : '750',
      allowShotSales: p.allowShotSales,
      shotVolumeMl: p.shotVolumeMl ? String(p.shotVolumeMl) : '30',
      wastagePercent: String(p.wastagePercent ?? 0),
      shotSellingPrice: p.shotSellingPrice !== null ? String(p.shotSellingPrice) : '',
      purchasePrice: String(p.purchasePrice),
      sellingPrice: String(p.sellingPrice),
      reorderLevel: String(p.reorderLevel),
      initialStock: '0',
      isActive: p.isActive,
    });
    setProductOpen(true);
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Inventory Management"
        description="Manage whole bottles, wastage-adjusted shot conversions, supplier receiving, stock adjustments, and movement history."
        actions={
          <>
            {hasPermission('inventory.receive') && (
              <Button variant="outline" size="sm" onClick={() => setReceiveOpen(true)}>
                <ArrowDownToLine className="h-3.5 w-3.5" />
                Receive Stock
              </Button>
            )}
            {hasPermission('inventory.adjust') && (
              <Button variant="outline" size="sm" onClick={() => setAdjustOpen(true)}>
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Adjust Stock
              </Button>
            )}
            {hasPermission('inventory.manage') && (
              <>
                <Button variant="outline" size="sm" onClick={() => setCsvOpen(true)}>
                  <Upload className="h-3.5 w-3.5" />
                  Import CSV
                </Button>
                <Button variant="amber" size="sm" onClick={() => { setForm(emptyProductForm); setProductOpen(true); }}>
                  <Plus className="h-3.5 w-3.5" />
                  Add Product
                </Button>
              </>
            )}
          </>
        }
      />

      {valuationQuery.data && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-[#E2E6EC] bg-white p-4">
            <p className="text-xs text-[#64748B]">Cost Valuation</p>
            <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#0F172A]">{formatKES(valuationQuery.data.costValuation)}</p>
          </div>
          <div className="rounded-lg border border-[#E2E6EC] bg-white p-4">
            <p className="text-xs text-[#64748B]">Retail Valuation</p>
            <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#0F172A]">{formatKES(valuationQuery.data.retailValuation)}</p>
          </div>
          <div className="rounded-lg border border-[#E2E6EC] bg-white p-4">
            <p className="text-xs text-[#64748B]">Potential Gross Margin</p>
            <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#15803D]">{formatKES(valuationQuery.data.potentialGrossMargin)}</p>
          </div>
          <div className="rounded-lg border border-[#E2E6EC] bg-white p-4">
            <p className="text-xs text-[#64748B]">Low / Out of Stock</p>
            <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#B45309]">
              {valuationQuery.data.lowStockCount} / {valuationQuery.data.outOfStockCount}
            </p>
          </div>
        </div>
      )}

      <Tabs defaultValue="products" className="space-y-4">
        <TabsList>
          <TabsTrigger value="products">Products</TabsTrigger>
          <TabsTrigger value="movements">Stock Movements</TabsTrigger>
          <TabsTrigger value="catalog">Categories, Brands &amp; Suppliers</TabsTrigger>
        </TabsList>

        <TabsContent value="products" className="space-y-4">
          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#94A3B8]" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search products, SKU, or barcode..." className="pl-9 bg-white" />
          </div>

          {productsQuery.isLoading ? (
            <TableSkeleton rows={6} cols={7} />
          ) : filteredProducts.length === 0 ? (
            <EmptyState
              title="No products yet"
              description="Add drinks, spirits, beers, wines, or soft drinks individually or import via CSV."
              action={hasPermission('inventory.manage') ? <Button variant="amber" onClick={() => { setForm(emptyProductForm); setProductOpen(true); }}>Add First Product</Button> : undefined}
            />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-[#E2E6EC] bg-white">
              <table className="w-full text-sm">
                <thead className="bg-[#F7F8FA] text-xs text-[#64748B]">
                  <tr>
                    <th className="px-4 py-3 text-left font-medium">Product</th>
                    <th className="px-4 py-3 text-left font-medium">Category</th>
                    <th className="px-4 py-3 text-right font-medium">Cost</th>
                    <th className="px-4 py-3 text-right font-medium">Selling Price</th>
                    <th className="px-4 py-3 text-right font-medium">Shot Price</th>
                    <th className="px-4 py-3 text-right font-medium">Stock</th>
                    <th className="px-4 py-3 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E6EC]">
                  {filteredProducts.map((p) => {
                    const out = p.currentStock <= 0;
                    const low = !out && p.currentStock <= p.reorderLevel;
                    return (
                      <tr key={p.id} className="hover:bg-[#F7F8FA]">
                        <td className="px-4 py-3">
                          <p className="font-medium text-[#0F172A]">{p.name}</p>
                          <p className="text-xs text-[#64748B] font-mono">
                            {p.sku || 'No SKU'}{p.bottleSizeLabel ? ` · ${p.bottleSizeLabel}` : ''}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-[#475569]">{p.categoryName || '—'}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#475569]">{formatKES(p.purchasePrice)}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#0F172A]">{formatKES(p.sellingPrice)}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#475569]">
                          {p.allowShotSales && p.shotSellingPrice !== null ? (
                            <span>{formatKES(p.shotSellingPrice)} <span className="text-[11px] text-[#64748B]">({Number(p.saleableShotsPerBottle ?? 0).toFixed(1)}/btl)</span></span>
                          ) : '—'}
                        </td>
                        <td className={`px-4 py-3 text-right font-mono tabular-nums font-medium ${out ? 'text-[#B91C1C]' : low ? 'text-[#B45309]' : 'text-[#0F172A]'}`}>
                          {formatStock(p.currentStock, p.stockUnit)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {hasPermission('inventory.manage') && (
                            <Button size="sm" variant="ghost" onClick={() => openEdit(p)}>Edit</Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>

        <TabsContent value="movements">
          {movementsQuery.isLoading ? (
            <TableSkeleton rows={6} cols={6} />
          ) : (movementsQuery.data ?? []).length === 0 ? (
            <EmptyState title="No stock movements yet" description="Every receive, sale, shot pour, refund, void, and adjustment is logged here." />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-[#E2E6EC] bg-white">
              <table className="w-full text-sm">
                <thead className="bg-[#F7F8FA] text-xs text-[#64748B]">
                  <tr>
                    <th className="px-4 py-3 text-left font-medium">Time</th>
                    <th className="px-4 py-3 text-left font-medium">Product</th>
                    <th className="px-4 py-3 text-left font-medium">Type</th>
                    <th className="px-4 py-3 text-right font-medium">Delta</th>
                    <th className="px-4 py-3 text-right font-medium">Balance</th>
                    <th className="px-4 py-3 text-left font-medium">Notes</th>
                    <th className="px-4 py-3 text-left font-medium">By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E6EC]">
                  {(movementsQuery.data ?? []).map((m) => (
                    <tr key={m.id} className="hover:bg-[#F7F8FA]">
                      <td className="px-4 py-2.5 text-xs font-mono text-[#64748B] whitespace-nowrap">{formatDateTime(m.createdAt)}</td>
                      <td className="px-4 py-2.5 font-medium text-[#0F172A]">{m.productName}</td>
                      <td className="px-4 py-2.5 text-xs capitalize text-[#475569]">{m.movementType.replace('_', ' ')}</td>
                      <td className={`px-4 py-2.5 text-right font-mono tabular-nums font-medium ${m.quantityDelta < 0 ? 'text-[#B91C1C]' : 'text-[#15803D]'}`}>
                        {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#0F172A]">{m.quantityAfter}</td>
                      <td className="px-4 py-2.5 text-xs text-[#64748B]">{m.notes || '—'}</td>
                      <td className="px-4 py-2.5 text-xs text-[#475569] whitespace-nowrap">{m.performedByName || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>

        <TabsContent value="catalog" className="grid gap-6 lg:grid-cols-3">
          <div className="rounded-lg border border-[#E2E6EC] bg-white p-5 space-y-4">
            <h3 className="font-display text-base font-semibold text-[#0F172A]">Categories</h3>
            <div className="flex gap-2">
              <Input value={newCategoryName} onChange={(e) => setNewCategoryName(e.target.value)} placeholder="New category name" />
              <Button disabled={newCategoryName.trim().length < 2} onClick={() => addCategory.mutate()}>Add</Button>
            </div>
            <ul className="divide-y divide-[#E2E6EC] text-sm">
              {(categoriesQuery.data ?? []).map((c) => (
                <li key={c.id} className="flex justify-between py-2">
                  <span>{c.name}</span>
                  <span className="font-mono text-xs text-[#64748B]">{c.productCount ?? 0}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-lg border border-[#E2E6EC] bg-white p-5 space-y-4">
            <h3 className="font-display text-base font-semibold text-[#0F172A]">Brands</h3>
            <div className="flex gap-2">
              <Input value={newBrandName} onChange={(e) => setNewBrandName(e.target.value)} placeholder="New brand name" />
              <Button disabled={newBrandName.trim().length < 2} onClick={() => addBrand.mutate()}>Add</Button>
            </div>
            <ul className="divide-y divide-[#E2E6EC] text-sm">
              {(brandsQuery.data ?? []).map((b) => (
                <li key={b.id} className="py-2">{b.name}</li>
              ))}
            </ul>
          </div>

          <div className="rounded-lg border border-[#E2E6EC] bg-white p-5 space-y-4">
            <h3 className="font-display text-base font-semibold text-[#0F172A]">Suppliers</h3>
            <div className="space-y-2">
              <Input value={newSupplier.name} onChange={(e) => setNewSupplier({ ...newSupplier, name: e.target.value })} placeholder="Supplier company name" />
              <div className="grid grid-cols-2 gap-2">
                <Input value={newSupplier.contactPerson} onChange={(e) => setNewSupplier({ ...newSupplier, contactPerson: e.target.value })} placeholder="Contact person" />
                <Input value={newSupplier.phone} onChange={(e) => setNewSupplier({ ...newSupplier, phone: e.target.value })} placeholder="Phone" />
              </div>
              <Button className="w-full" disabled={newSupplier.name.trim().length < 2} onClick={() => addSupplier.mutate()}>Add Supplier</Button>
            </div>
            <ul className="divide-y divide-[#E2E6EC] text-sm">
              {(suppliersQuery.data ?? []).map((s) => (
                <li key={s.id} className="py-2">
                  <p className="font-medium text-[#0F172A]">{s.name}</p>
                  <p className="text-xs text-[#64748B]">{s.contactPerson || '—'} · {s.phone || '—'}</p>
                </li>
              ))}
            </ul>
          </div>
        </TabsContent>
      </Tabs>

      {/* Product Add/Edit Dialog */}
      <Dialog open={productOpen} onOpenChange={setProductOpen}>
        <DialogContent maxWidthClass="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{form.id ? 'Edit Product' : 'Add Product'}</DialogTitle>
            <DialogDescription>Configure whole-unit pricing and optional wastage-adjusted shot sales.</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              saveProductMutation.mutate();
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1 sm:col-span-2">
                <Label>Product Name</Label>
                <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Gilbey's Gin 750ml" />
              </div>
              <div className="space-y-1">
                <Label>Category</Label>
                <Select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
                  <option value="">Select category</option>
                  {(categoriesQuery.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Brand</Label>
                <Select value={form.brandId} onChange={(e) => setForm({ ...form, brandId: e.target.value })}>
                  <option value="">Select brand</option>
                  {(brandsQuery.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </Select>
              </div>
              <div className="space-y-1">
                <Label>SKU</Label>
                <Input value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} placeholder="GIN-750" />
              </div>
              <div className="space-y-1">
                <Label>Barcode</Label>
                <Input value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} placeholder="EAN / UPC" />
              </div>
              <div className="space-y-1">
                <Label>Stock Unit</Label>
                <Input required value={form.stockUnit} onChange={(e) => setForm({ ...form, stockUnit: e.target.value })} placeholder="bottle" />
              </div>
              <div className="space-y-1">
                <Label>Bottle / Pack Label</Label>
                <Input value={form.bottleSizeLabel} onChange={(e) => setForm({ ...form, bottleSizeLabel: e.target.value })} placeholder="750ml" />
              </div>
              <div className="space-y-1">
                <Label>Purchase Cost (KES)</Label>
                <Input type="number" step="any" min="0" required value={form.purchasePrice} onChange={(e) => setForm({ ...form, purchasePrice: e.target.value })} className="font-mono" />
              </div>
              <div className="space-y-1">
                <Label>Whole Selling Price (KES)</Label>
                <Input type="number" step="any" min="0" required value={form.sellingPrice} onChange={(e) => setForm({ ...form, sellingPrice: e.target.value })} className="font-mono" />
              </div>
              {!form.id && (
                <div className="space-y-1">
                  <Label>Opening Stock</Label>
                  <Input type="number" step="any" min="0" value={form.initialStock} onChange={(e) => setForm({ ...form, initialStock: e.target.value })} className="font-mono" />
                </div>
              )}
              <div className="space-y-1">
                <Label>Reorder Level</Label>
                <Input type="number" step="any" min="0" value={form.reorderLevel} onChange={(e) => setForm({ ...form, reorderLevel: e.target.value })} className="font-mono" />
              </div>
            </div>

            <div className="rounded-md border border-[#E2E6EC] p-4 space-y-3 bg-[#F7F8FA]">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-[#0F172A]">Allow Individual Shot Sales</p>
                  <p className="text-xs text-[#64748B]">Deducts the exact fraction from bottle stock on every shot sold.</p>
                </div>
                <Switch checked={form.allowShotSales} onCheckedChange={(v) => setForm({ ...form, allowShotSales: v })} />
              </div>

              {form.allowShotSales && (
                <>
                  <div className="grid gap-3 sm:grid-cols-4">
                    <div className="space-y-1">
                      <Label>Bottle Vol (ml)</Label>
                      <Input type="number" min="1" required value={form.bottleVolumeMl} onChange={(e) => setForm({ ...form, bottleVolumeMl: e.target.value })} className="font-mono" />
                    </div>
                    <div className="space-y-1">
                      <Label>Shot Vol (ml)</Label>
                      <Input type="number" min="1" required value={form.shotVolumeMl} onChange={(e) => setForm({ ...form, shotVolumeMl: e.target.value })} className="font-mono" />
                    </div>
                    <div className="space-y-1">
                      <Label>Wastage (%)</Label>
                      <Input type="number" min="0" max="49" step="0.5" value={form.wastagePercent} onChange={(e) => setForm({ ...form, wastagePercent: e.target.value })} className="font-mono" />
                    </div>
                    <div className="space-y-1">
                      <Label>Shot Price (KES)</Label>
                      <Input type="number" min="0" step="any" required value={form.shotSellingPrice} onChange={(e) => setForm({ ...form, shotSellingPrice: e.target.value })} className="font-mono" />
                    </div>
                  </div>
                  {shotPreview && (
                    <p className="text-xs text-[#475569] font-mono tabular-nums">
                      Theoretical: {shotPreview.theoreticalShots} shots · Saleable: {shotPreview.saleableShots} shots/btl · Deducts {shotPreview.bottlesPerShot} btl/shot · Cost/shot: {formatKES(shotPreview.costPerShot)}
                    </p>
                  )}
                </>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setProductOpen(false)}>Cancel</Button>
              <Button type="submit" variant="amber" disabled={saveProductMutation.isPending}>
                {saveProductMutation.isPending ? 'Saving...' : 'Save Product'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Receive Stock Dialog */}
      <Dialog open={receiveOpen} onOpenChange={setReceiveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Receive Supplier Stock</DialogTitle>
            <DialogDescription>Creates a purchase record, batch entry, and stock movement.</DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); receiveMutation.mutate(); }}>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Reference #</Label>
                <Input required value={receiveForm.referenceNumber} onChange={(e) => setReceiveForm({ ...receiveForm, referenceNumber: e.target.value })} placeholder="PO-2026-001" />
              </div>
              <div className="space-y-1">
                <Label>Purchase Date</Label>
                <Input type="date" required value={receiveForm.purchaseDate} onChange={(e) => setReceiveForm({ ...receiveForm, purchaseDate: e.target.value })} />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Supplier</Label>
              <Select value={receiveForm.supplierId} onChange={(e) => setReceiveForm({ ...receiveForm, supplierId: e.target.value })}>
                <option value="">Select supplier (optional)</option>
                {(suppliersQuery.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Product</Label>
              <Select required value={receiveForm.productId} onChange={(e) => setReceiveForm({ ...receiveForm, productId: e.target.value })}>
                <option value="">Select product</option>
                {(productsQuery.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Quantity</Label>
                <Input type="number" step="any" min="0.01" required value={receiveForm.quantity} onChange={(e) => setReceiveForm({ ...receiveForm, quantity: e.target.value })} className="font-mono" />
              </div>
              <div className="space-y-1">
                <Label>Unit Cost (KES)</Label>
                <Input type="number" step="any" min="0" required value={receiveForm.unitCost} onChange={(e) => setReceiveForm({ ...receiveForm, unitCost: e.target.value })} className="font-mono" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setReceiveOpen(false)}>Cancel</Button>
              <Button type="submit" variant="amber" disabled={receiveMutation.isPending}>Receive Stock</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Adjust Stock Dialog */}
      <Dialog open={adjustOpen} onOpenChange={setAdjustOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Adjust Stock</DialogTitle>
            <DialogDescription>Every manual adjustment requires a documented reason for the movement log.</DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); adjustMutation.mutate(); }}>
            <div className="space-y-1">
              <Label>Product</Label>
              <Select required value={adjustForm.productId} onChange={(e) => setAdjustForm({ ...adjustForm, productId: e.target.value })}>
                <option value="">Select product</option>
                {(productsQuery.data ?? []).map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({formatStock(p.currentStock, p.stockUnit)})</option>
                ))}
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Type</Label>
                <Select value={adjustForm.adjustmentType} onChange={(e) => setAdjustForm({ ...adjustForm, adjustmentType: e.target.value })}>
                  {ADJUSTMENT_TYPES.map((t) => <option key={t} value={t}>{t.replace('_', ' ')}</option>)}
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Delta (+/- quantity)</Label>
                <Input type="number" step="any" required value={adjustForm.quantityDelta} onChange={(e) => setAdjustForm({ ...adjustForm, quantityDelta: e.target.value })} placeholder="-1 or +3" className="font-mono" />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Reason</Label>
              <Textarea required value={adjustForm.reason} onChange={(e) => setAdjustForm({ ...adjustForm, reason: e.target.value })} placeholder="Document breakage, spillage, or stock count variance..." />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setAdjustOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={adjustMutation.isPending}>Record Adjustment</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* CSV Bulk Import Dialog */}
      <Dialog open={csvOpen} onOpenChange={setCsvOpen}>
        <DialogContent maxWidthClass="max-w-xl">
          <DialogHeader>
            <DialogTitle>Bulk Product Import (CSV)</DialogTitle>
            <DialogDescription>
              Paste CSV rows with header: name,sku,barcode,stockUnit,bottleSize,purchasePrice,sellingPrice,initialStock,reorderLevel,allowShotSales,bottleVolumeMl,shotVolumeMl,shotSellingPrice,wastagePercent
            </DialogDescription>
          </DialogHeader>
          <Textarea
            rows={8}
            className="font-mono text-xs"
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder={`name,sku,stockUnit,purchasePrice,sellingPrice,initialStock,allowShotSales,bottleVolumeMl,shotVolumeMl,shotSellingPrice\nExample Gin 750ml,GIN-01,bottle,1400,2500,12,true,750,30,150`}
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCsvOpen(false)}>Cancel</Button>
            <Button variant="amber" disabled={!csvText.trim() || importCsvMutation.isPending} onClick={() => importCsvMutation.mutate()}>
              Import Products
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
