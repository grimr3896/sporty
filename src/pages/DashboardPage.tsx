import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  BarChart,
  Bar,
} from 'recharts';
import { RefreshCw } from 'lucide-react';
import { api } from '@/src/lib/api';
import { formatKES, formatStock } from '@/shared/constants/index.ts';
import type { DashboardMetrics } from '@/shared/types/index.ts';
import { PageHeader, EmptyState, TableSkeleton } from '@/src/components/layout/PageHeader';
import { Button } from '@/src/components/ui/button';

function MetricCell({
  label,
  value,
  meta,
  highlight = false,
}: {
  label: string;
  value: string;
  meta?: string;
  highlight?: boolean;
}) {
  return (
    <div className="rounded-lg border border-[#E2E6EC] bg-white p-5">
      <p className="text-xs font-medium text-[#64748B]">{label}</p>
      <p
        className={`mt-2 font-mono text-xl font-semibold tabular-nums tracking-tight ${
          highlight ? 'text-[#B45309]' : 'text-[#0F172A]'
        }`}
      >
        {value}
      </p>
      {meta && <p className="mt-1 text-xs text-[#64748B] tabular-nums">{meta}</p>}
    </div>
  );
}

export function DashboardPage() {
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api.get<DashboardMetrics>('/api/reports/dashboard'),
  });

  if (isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Dashboard" description="Live revenue, payment breakdowns, stock alerts, and waiter balances." />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-24 rounded-lg border border-[#E2E6EC] bg-white animate-pulse" />
          ))}
        </div>
        <TableSkeleton rows={5} cols={4} />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Dashboard" />
        <EmptyState
          title="Unable to load dashboard metrics"
          description={error instanceof Error ? error.message : 'Verify your database connection and try again.'}
          action={<Button onClick={() => void refetch()}>Retry</Button>}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description="Real-time operational snapshot computed directly from PostgreSQL sales, payments, stock, and expense records."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => void refetch()} disabled={isFetching}>
              <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            <Button asChild variant="amber" size="sm">
              <Link to="/pos">Open POS Register</Link>
            </Button>
          </>
        }
      />

      {/* Primary KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCell
          label="Today's Sales"
          value={formatKES(data.todayRevenue)}
          meta={`${data.todaySalesCount} transactions today`}
          highlight
        />
        <MetricCell
          label="Total Revenue"
          value={formatKES(data.totalRevenue)}
          meta={`${data.productsSold} total servings/units sold`}
        />
        <MetricCell
          label="Gross Profit"
          value={formatKES(data.grossProfit)}
          meta={`Revenue less purchase COGS`}
        />
        <MetricCell
          label="Estimated Net Profit"
          value={formatKES(data.estimatedNetProfit)}
          meta={`Gross profit less expenses`}
        />
        <MetricCell label="Cash Sales" value={formatKES(data.cashSales)} />
        <MetricCell label="M-Pesa Sales" value={formatKES(data.mpesaSales)} />
        <MetricCell label="Card Sales" value={formatKES(data.cardSales)} />
        <MetricCell
          label="Total Expenses"
          value={formatKES(data.totalExpenses)}
          meta={`Net Sales: ${formatKES(data.netSales)}`}
        />
      </div>

      {/* Operational Accountability Strip */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Link to="/waiters" className="rounded-lg border border-[#E2E6EC] bg-white p-5 transition-colors hover:border-[#B45309]">
          <p className="text-xs font-medium text-[#64748B]">Outstanding Waiter Balances</p>
          <p className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-[#0F172A]">
            {formatKES(data.outstandingWaiterBalance)}
          </p>
          <p className="mt-1 text-xs text-[#64748B]">Awaiting cashier settlement</p>
        </Link>
        <Link to="/inventory" className="rounded-lg border border-[#E2E6EC] bg-white p-5 transition-colors hover:border-[#B45309]">
          <p className="text-xs font-medium text-[#64748B]">Low-Stock Products</p>
          <p className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-[#0F172A]">
            {data.lowStockCount}
          </p>
          <p className="mt-1 text-xs text-[#64748B]">At or below reorder level</p>
        </Link>
        <Link to="/shifts" className="rounded-lg border border-[#E2E6EC] bg-white p-5 transition-colors hover:border-[#B45309]">
          <p className="text-xs font-medium text-[#64748B]">Active Cashier Shifts</p>
          <p className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-[#0F172A]">
            {data.activeShiftsCount}
          </p>
          <p className="mt-1 text-xs text-[#64748B]">Currently open registers</p>
        </Link>
      </div>

      {/* Charts */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8 rounded-lg border border-[#E2E6EC] bg-white p-5">
          <div className="mb-4">
            <h2 className="font-display text-base font-semibold text-[#0F172A]">Sales vs Expenses (Last 14 Days)</h2>
            <p className="text-xs text-[#64748B]">Daily completed revenue compared against recorded expenses (KES)</p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.salesOverTime}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E6EC" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748B' }} tickFormatter={(v: string) => v.slice(5)} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip
                  formatter={(value: unknown) => formatKES(Number(value))}
                  contentStyle={{ borderRadius: 8, border: '1px solid #E2E6EC', fontSize: 12 }}
                />
                <Area type="monotone" dataKey="revenue" name="Revenue" stroke="#0F172A" fill="#0F172A" fillOpacity={0.08} strokeWidth={2} />
                <Area type="monotone" dataKey="expenses" name="Expenses" stroke="#B45309" fill="#B45309" fillOpacity={0.08} strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-4 rounded-lg border border-[#E2E6EC] bg-white p-5">
          <div className="mb-4">
            <h2 className="font-display text-base font-semibold text-[#0F172A]">Sales by Payment Method</h2>
            <p className="text-xs text-[#64748B]">Cumulative verified payments</p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.salesByPayment}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E6EC" />
                <XAxis dataKey="method" tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip
                  formatter={(value: unknown) => formatKES(Number(value))}
                  contentStyle={{ borderRadius: 8, border: '1px solid #E2E6EC', fontSize: 12 }}
                />
                <Bar dataKey="amount" name="Amount" fill="#B45309" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Bottom Tables */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-lg border border-[#E2E6EC] bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E6EC]">
            <h2 className="font-display text-base font-semibold text-[#0F172A]">Best-Selling Products</h2>
          </div>
          {data.bestSellingProducts.length === 0 ? (
            <p className="p-5 text-sm text-[#64748B]">No sales recorded yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-[#F7F8FA] text-xs text-[#64748B]">
                <tr>
                  <th className="px-5 py-2.5 text-left font-medium">Product</th>
                  <th className="px-5 py-2.5 text-right font-medium">Units Sold</th>
                  <th className="px-5 py-2.5 text-right font-medium">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC]">
                {data.bestSellingProducts.map((p) => (
                  <tr key={p.productName} className="hover:bg-[#F7F8FA]">
                    <td className="px-5 py-2.5 font-medium text-[#0F172A]">{p.productName}</td>
                    <td className="px-5 py-2.5 text-right font-mono tabular-nums text-[#475569]">{p.quantity}</td>
                    <td className="px-5 py-2.5 text-right font-mono tabular-nums text-[#0F172A]">{formatKES(p.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="rounded-lg border border-[#E2E6EC] bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E6EC] flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[#0F172A]">Sales by Category</h2>
            <Link to="/reports" className="text-xs font-medium text-[#B45309] hover:underline">Full Reports</Link>
          </div>
          {data.salesByCategory.length === 0 ? (
            <p className="p-5 text-sm text-[#64748B]">No category sales data yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-[#F7F8FA] text-xs text-[#64748B]">
                <tr>
                  <th className="px-5 py-2.5 text-left font-medium">Category</th>
                  <th className="px-5 py-2.5 text-right font-medium">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC]">
                {data.salesByCategory.map((c) => (
                  <tr key={c.categoryName} className="hover:bg-[#F7F8FA]">
                    <td className="px-5 py-2.5 font-medium text-[#0F172A]">{c.categoryName}</td>
                    <td className="px-5 py-2.5 text-right font-mono tabular-nums text-[#0F172A]">{formatKES(c.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Low Stock Watchlist */}
      <div className="rounded-lg border border-[#E2E6EC] bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E6EC] flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-[#0F172A]">Low-Stock Alerts</h2>
          <Link to="/inventory" className="text-xs font-medium text-[#B45309] hover:underline">Manage Inventory</Link>
        </div>
        {data.lowStockProducts.length === 0 ? (
          <p className="p-5 text-sm text-[#64748B]">All active products are stocked above their reorder threshold.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#F7F8FA] text-xs text-[#64748B]">
                <tr>
                  <th className="px-5 py-2.5 text-left font-medium">Product</th>
                  <th className="px-5 py-2.5 text-right font-medium">Current Stock</th>
                  <th className="px-5 py-2.5 text-right font-medium">Reorder Level</th>
                  <th className="px-5 py-2.5 text-right font-medium">State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC]">
                {data.lowStockProducts.map((item) => (
                  <tr key={item.id} className="hover:bg-[#F7F8FA]">
                    <td className="px-5 py-2.5 font-medium text-[#0F172A]">{item.name}</td>
                    <td className="px-5 py-2.5 text-right font-mono tabular-nums text-[#0F172A]">{formatStock(item.currentStock, item.stockUnit)}</td>
                    <td className="px-5 py-2.5 text-right font-mono tabular-nums text-[#64748B]">{formatStock(item.reorderLevel, item.stockUnit)}</td>
                    <td className={`px-5 py-2.5 text-right text-xs font-medium ${item.currentStock <= 0 ? 'text-[#B91C1C]' : 'text-[#B45309]'}`}>
                      {item.currentStock <= 0 ? 'Out of stock' : 'Low stock'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
