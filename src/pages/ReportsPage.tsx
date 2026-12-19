import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FileText } from 'lucide-react';
import { api } from '@/src/lib/api';
import { exportCsv, exportPdfTable } from '@/src/lib/export';
import { formatKES } from '@/shared/constants/index.ts';
import { PageHeader, TableSkeleton } from '@/src/components/layout/PageHeader';
import { Button } from '@/src/components/ui/button';
import { Input } from '@/src/components/ui/input';
import { Label, Tabs, TabsList, TabsTrigger, TabsContent } from '@/src/components/ui/primitives';
import { useAuth } from '@/src/context/AuthContext';

interface SalesReport {
  from: string;
  to: string;
  daily: Array<{ date: string; transactions: number; revenue: number; cogs: number; grossProfit: number; discounts: number }>;
  byProduct: Array<{ productName: string; sellingUnit: string; quantity: number; revenue: number; cogs: number; grossProfit: number }>;
  byCategory: Array<{ categoryName: string; quantity: number; revenue: number; cogs: number; grossProfit: number }>;
  byPayment: Array<{ paymentMethod: string; count: number; total: number }>;
  byCashier: Array<{ cashierName: string; transactions: number; revenue: number }>;
  byWaiter: Array<{ waiterName: string; tabsCount: number; totalTaken: number; totalSettled: number; outstanding: number }>;
}

interface FinancialReport {
  from: string;
  to: string;
  transactions: number;
  revenue: number;
  discounts: number;
  tax: number;
  cogs: number;
  grossProfit: number;
  grossMarginPercent: number;
  expenses: number;
  netProfit: number;
  netMarginPercent: number;
  closedShifts: number;
  cashVarianceTotal: number;
  expensesByCategory: Array<{ categoryName: string; total: number }>;
  methodology: string;
}

interface InventoryReportRow {
  id: string;
  name: string;
  sku: string | null;
  categoryName: string;
  stockUnit: string;
  currentStock: number;
  purchasePrice: number;
  sellingPrice: number;
  costValue: number;
  retailValue: number;
  potentialMargin: number;
}

export function ReportsPage() {
  const { hasPermission } = useAuth();
  const [from, setFrom] = useState(new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10));
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));

  const salesQuery = useQuery({
    queryKey: ['report-sales', from, to],
    queryFn: () => api.get<SalesReport>(`/api/reports/sales?from=${from}&to=${to}`),
  });
  const finQuery = useQuery({
    queryKey: ['report-financial', from, to],
    queryFn: () => api.get<FinancialReport>(`/api/reports/financial?from=${from}&to=${to}`),
    enabled: hasPermission('reports.financial'),
  });
  const invQuery = useQuery({
    queryKey: ['report-inventory'],
    queryFn: () => api.get<InventoryReportRow[]>('/api/reports/inventory'),
  });

  function exportDailyCsv() {
    const rows = (salesQuery.data?.daily ?? []).map((r) => [r.date, r.transactions, r.revenue, r.cogs, r.grossProfit, r.discounts]);
    exportCsv(`galaxy-inn-sales-${from}-to-${to}.csv`, ['Date', 'Transactions', 'Revenue', 'COGS', 'Gross Profit', 'Discounts'], rows);
  }

  function exportDailyPdf() {
    const rows = (salesQuery.data?.daily ?? []).map((r) => [r.date, r.transactions, formatKES(r.revenue), formatKES(r.cogs), formatKES(r.grossProfit)]);
    exportPdfTable(`galaxy-inn-sales-${from}-to-${to}.pdf`, 'Sales Report', `Period: ${from} to ${to}`, ['Date', 'Tx', 'Revenue', 'COGS', 'Gross Profit'], rows);
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Financial & Sales Reports"
        description="Revenue, Cost of Goods Sold (COGS), gross profit, expenses, and net profit computed accurately from PostgreSQL."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={exportDailyCsv} disabled={!salesQuery.data}>
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
            <Button variant="outline" size="sm" onClick={exportDailyPdf} disabled={!salesQuery.data}>
              <FileText className="h-3.5 w-3.5" />
              Export PDF
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-[#E2E6EC] bg-white p-4">
        <div className="space-y-1">
          <Label>From Date</Label>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label>To Date</Label>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </div>

      <Tabs defaultValue="sales" className="space-y-4">
        <TabsList>
          <TabsTrigger value="sales">Daily Sales</TabsTrigger>
          <TabsTrigger value="products">By Product &amp; Category</TabsTrigger>
          <TabsTrigger value="staff">Cashier &amp; Waiter</TabsTrigger>
          <TabsTrigger value="valuation">Stock Valuation</TabsTrigger>
          {hasPermission('reports.financial') && <TabsTrigger value="financial">Profit &amp; Loss</TabsTrigger>}
        </TabsList>

        <TabsContent value="sales" className="space-y-4">
          {salesQuery.isLoading ? (
            <TableSkeleton rows={5} cols={5} />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-[#E2E6EC] bg-white">
              <table className="w-full text-sm">
                <thead className="bg-[#F7F8FA] text-xs text-[#64748B]">
                  <tr>
                    <th className="px-4 py-3 text-left font-medium">Date</th>
                    <th className="px-4 py-3 text-right font-medium">Transactions</th>
                    <th className="px-4 py-3 text-right font-medium">Revenue</th>
                    <th className="px-4 py-3 text-right font-medium">COGS</th>
                    <th className="px-4 py-3 text-right font-medium">Gross Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E6EC]">
                  {(salesQuery.data?.daily ?? []).map((r) => (
                    <tr key={r.date} className="hover:bg-[#F7F8FA]">
                      <td className="px-4 py-2.5 font-mono text-xs">{r.date}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{r.transactions}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatKES(r.revenue)}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#64748B]">{formatKES(r.cogs)}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium text-[#15803D]">{formatKES(r.grossProfit)}</td>
                    </tr>
                  ))}
                  {(salesQuery.data?.daily ?? []).length === 0 && (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-sm text-[#64748B]">No completed sales in selected date range.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>

        <TabsContent value="products" className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-lg border border-[#E2E6EC] bg-white overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E2E6EC] font-display text-sm font-semibold">Sales by Product</div>
            <table className="w-full text-xs">
              <thead className="bg-[#F7F8FA] text-[#64748B]">
                <tr>
                  <th className="px-4 py-2.5 text-left">Product</th>
                  <th className="px-4 py-2.5 text-right">Qty</th>
                  <th className="px-4 py-2.5 text-right">Revenue</th>
                  <th className="px-4 py-2.5 text-right">Gross Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC]">
                {(salesQuery.data?.byProduct ?? []).map((p, idx) => (
                  <tr key={idx}>
                    <td className="px-4 py-2.5">{p.productName} <span className="text-[#64748B]">({p.sellingUnit})</span></td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{p.quantity}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatKES(p.revenue)}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#15803D]">{formatKES(p.grossProfit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="rounded-lg border border-[#E2E6EC] bg-white overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E2E6EC] font-display text-sm font-semibold">Sales by Category</div>
            <table className="w-full text-xs">
              <thead className="bg-[#F7F8FA] text-[#64748B]">
                <tr>
                  <th className="px-4 py-2.5 text-left">Category</th>
                  <th className="px-4 py-2.5 text-right">Revenue</th>
                  <th className="px-4 py-2.5 text-right">Gross Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC]">
                {(salesQuery.data?.byCategory ?? []).map((c, idx) => (
                  <tr key={idx}>
                    <td className="px-4 py-2.5 font-medium">{c.categoryName}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatKES(c.revenue)}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#15803D]">{formatKES(c.grossProfit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </TabsContent>

        <TabsContent value="staff" className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-lg border border-[#E2E6EC] bg-white overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E2E6EC] font-display text-sm font-semibold">Cashier Performance</div>
            <table className="w-full text-xs">
              <thead className="bg-[#F7F8FA] text-[#64748B]">
                <tr>
                  <th className="px-4 py-2.5 text-left">Cashier</th>
                  <th className="px-4 py-2.5 text-right">Sales</th>
                  <th className="px-4 py-2.5 text-right">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC]">
                {(salesQuery.data?.byCashier ?? []).map((c, i) => (
                  <tr key={i}>
                    <td className="px-4 py-2.5 font-medium">{c.cashierName}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{c.transactions}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatKES(c.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="rounded-lg border border-[#E2E6EC] bg-white overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E2E6EC] font-display text-sm font-semibold">Waiter Performance</div>
            <table className="w-full text-xs">
              <thead className="bg-[#F7F8FA] text-[#64748B]">
                <tr>
                  <th className="px-4 py-2.5 text-left">Waiter</th>
                  <th className="px-4 py-2.5 text-right">Taken</th>
                  <th className="px-4 py-2.5 text-right">Settled</th>
                  <th className="px-4 py-2.5 text-right">Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC]">
                {(salesQuery.data?.byWaiter ?? []).map((w, i) => (
                  <tr key={i}>
                    <td className="px-4 py-2.5 font-medium">{w.waiterName}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatKES(w.totalTaken)}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#15803D]">{formatKES(w.totalSettled)}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#B45309]">{formatKES(w.outstanding)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </TabsContent>

        <TabsContent value="valuation">
          <div className="overflow-x-auto rounded-lg border border-[#E2E6EC] bg-white">
            <table className="w-full text-sm">
              <thead className="bg-[#F7F8FA] text-xs text-[#64748B]">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">Product</th>
                  <th className="px-4 py-3 text-right font-medium">Stock</th>
                  <th className="px-4 py-3 text-right font-medium">Cost Value</th>
                  <th className="px-4 py-3 text-right font-medium">Retail Value</th>
                  <th className="px-4 py-3 text-right font-medium">Potential Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC]">
                {(invQuery.data ?? []).map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2.5 font-medium">{r.name}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{r.currentStock} {r.stockUnit}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatKES(r.costValue)}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatKES(r.retailValue)}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#15803D]">{formatKES(r.potentialMargin)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </TabsContent>

        {hasPermission('reports.financial') && (
          <TabsContent value="financial" className="space-y-4">
            {finQuery.data && (
              <>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-lg border border-[#E2E6EC] bg-white p-5">
                    <p className="text-xs text-[#64748B]">Revenue</p>
                    <p className="mt-1 font-mono text-xl font-semibold tabular-nums">{formatKES(finQuery.data.revenue)}</p>
                  </div>
                  <div className="rounded-lg border border-[#E2E6EC] bg-white p-5">
                    <p className="text-xs text-[#64748B]">Gross Profit ({finQuery.data.grossMarginPercent}%)</p>
                    <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#0F172A]">{formatKES(finQuery.data.grossProfit)}</p>
                    <p className="text-xs text-[#64748B] mt-1">COGS: {formatKES(finQuery.data.cogs)}</p>
                  </div>
                  <div className="rounded-lg border border-[#E2E6EC] bg-white p-5">
                    <p className="text-xs text-[#64748B]">Operating Expenses</p>
                    <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#B91C1C]">{formatKES(finQuery.data.expenses)}</p>
                  </div>
                  <div className="rounded-lg border border-[#E2E6EC] bg-white p-5">
                    <p className="text-xs text-[#64748B]">Net Profit ({finQuery.data.netMarginPercent}%)</p>
                    <p className={`mt-1 font-mono text-xl font-semibold tabular-nums ${finQuery.data.netProfit >= 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'}`}>
                      {formatKES(finQuery.data.netProfit)}
                    </p>
                  </div>
                </div>
                <p className="rounded-lg border border-[#E2E6EC] bg-white p-4 text-xs leading-relaxed text-[#475569]">
                  <strong>Calculation method:</strong> {finQuery.data.methodology}
                </p>
              </>
            )}
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
