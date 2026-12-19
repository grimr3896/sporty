import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Search, ReceiptText, RotateCcw, Ban } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError } from '@/src/lib/api';
import { formatKES, formatDateTime } from '@/shared/constants/index.ts';
import type { Sale } from '@/shared/types/index.ts';
import type { PaymentMethod } from '@/shared/constants/index.ts';
import { PageHeader, EmptyState, TableSkeleton } from '@/src/components/layout/PageHeader';
import { Button } from '@/src/components/ui/button';
import { Input, Select, Textarea } from '@/src/components/ui/input';
import { Label, Switch } from '@/src/components/ui/primitives';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/src/components/ui/dialog';
import { ReceiptDialog } from '@/src/components/pos/ReceiptDialog';
import { useAuth } from '@/src/context/AuthContext';

export function SalesPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);

  const [actionMode, setActionMode] = useState<'refund' | 'void' | null>(null);
  const [actionSale, setActionSale] = useState<Sale | null>(null);
  const [reason, setReason] = useState('');
  const [refundAmount, setRefundAmount] = useState('');
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>('cash');
  const [restockItems, setRestockItems] = useState(true);

  const { data, isLoading } = useQuery({
    queryKey: ['sales', status, search],
    queryFn: () => {
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      if (search.trim()) params.set('search', search.trim());
      return api.get<Sale[]>(`/api/sales?${params.toString()}`);
    },
  });

  async function openReceipt(saleId: string) {
    try {
      const detail = await api.get<Sale>(`/api/sales/${saleId}`);
      setSelectedSale(detail);
      setReceiptOpen(true);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Unable to load receipt.');
    }
  }

  const voidMutation = useMutation({
    mutationFn: () => api.post(`/api/sales/${actionSale!.id}/void`, { reason, restockItems }),
    onSuccess: () => {
      toast.success('Sale voided.');
      setActionMode(null);
      setReason('');
      void qc.invalidateQueries({ queryKey: ['sales'] });
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['waiters'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Void failed.'),
  });

  const refundMutation = useMutation({
    mutationFn: () =>
      api.post(`/api/sales/${actionSale!.id}/refund`, {
        refundAmount: Number(refundAmount),
        paymentMethod: refundMethod,
        reason,
        restockItems,
      }),
    onSuccess: () => {
      toast.success('Refund recorded.');
      setActionMode(null);
      setReason('');
      void qc.invalidateQueries({ queryKey: ['sales'] });
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Refund failed.'),
  });

  const statusTone = (st: string) => {
    if (st === 'completed') return 'text-[#15803D]';
    if (st === 'awaiting_payment' || st === 'partial') return 'text-[#B45309]';
    return 'text-[#B91C1C]';
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sales Ledger"
        description="Permanent transaction records, split payment receipts, refunds, and authorized voids."
      />

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#94A3B8]" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search receipt #, waiter, or customer..."
            className="pl-9 bg-white"
          />
        </div>
        <Select className="sm:w-48 bg-white" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All Statuses</option>
          <option value="completed">Completed</option>
          <option value="awaiting_payment">Awaiting Payment</option>
          <option value="partial">Partial</option>
          <option value="refunded">Refunded</option>
          <option value="voided">Voided</option>
        </Select>
      </div>

      {isLoading ? (
        <TableSkeleton rows={6} cols={6} />
      ) : !data || data.length === 0 ? (
        <EmptyState
          title="No sales found"
          description="Completed POS transactions and open waiter tabs will appear here."
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[#E2E6EC] bg-white">
          <table className="w-full text-sm">
            <thead className="bg-[#F7F8FA] text-xs text-[#64748B]">
              <tr>
                <th className="px-4 py-3 text-left font-medium">Receipt</th>
                <th className="px-4 py-3 text-left font-medium">Date</th>
                <th className="px-4 py-3 text-left font-medium">Cashier</th>
                <th className="px-4 py-3 text-left font-medium">Waiter</th>
                <th className="px-4 py-3 text-left font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Total</th>
                <th className="px-4 py-3 text-right font-medium">Paid</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E6EC]">
              {data.map((sale) => (
                <tr key={sale.id} className="hover:bg-[#F7F8FA]">
                  <td className="px-4 py-3 font-mono font-medium text-[#0F172A] whitespace-nowrap">{sale.receiptNumber}</td>
                  <td className="px-4 py-3 text-xs text-[#475569] whitespace-nowrap tabular-nums">{formatDateTime(sale.createdAt)}</td>
                  <td className="px-4 py-3 text-[#334155] whitespace-nowrap">{sale.cashierName}</td>
                  <td className="px-4 py-3 text-[#475569] whitespace-nowrap">{sale.waiterName || '—'}</td>
                  <td className={`px-4 py-3 text-xs font-medium capitalize whitespace-nowrap ${statusTone(sale.status)}`}>
                    {sale.status.replace('_', ' ')}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#0F172A] whitespace-nowrap">{formatKES(sale.totalAmount)}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#475569] whitespace-nowrap">{formatKES(sale.amountPaid)}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <Button size="sm" variant="ghost" onClick={() => void openReceipt(sale.id)}>
                        <ReceiptText className="h-3.5 w-3.5" />
                        Receipt
                      </Button>
                      {hasPermission('sales.refund') && sale.amountPaid > 0 && sale.status !== 'refunded' && sale.status !== 'voided' && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setActionSale(sale);
                            setRefundAmount(String(sale.amountPaid));
                            setRestockItems(true);
                            setReason('');
                            setActionMode('refund');
                          }}
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Refund
                        </Button>
                      )}
                      {hasPermission('sales.void') && sale.status !== 'voided' && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-[#B91C1C]"
                          onClick={() => {
                            setActionSale(sale);
                            setRestockItems(true);
                            setReason('');
                            setActionMode('void');
                          }}
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Void
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ReceiptDialog sale={selectedSale} open={receiptOpen} onOpenChange={setReceiptOpen} />

      <Dialog open={actionMode !== null} onOpenChange={(open) => !open && setActionMode(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{actionMode === 'refund' ? 'Issue Refund' : 'Void Sale'}</DialogTitle>
            <DialogDescription>
              {actionSale?.receiptNumber} · Total {formatKES(actionSale?.totalAmount)}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {actionMode === 'refund' && (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Refund Amount (KES)</Label>
                  <Input type="number" min="0.01" step="any" value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} className="font-mono" />
                </div>
                <div className="space-y-1.5">
                  <Label>Payment Method</Label>
                  <Select value={refundMethod} onChange={(e) => setRefundMethod(e.target.value as PaymentMethod)}>
                    <option value="cash">Cash</option>
                    <option value="mpesa">M-Pesa</option>
                    <option value="card">Card</option>
                  </Select>
                </div>
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Reason (Required for Audit Log)</Label>
              <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Explain why this transaction is being reversed..." />
            </div>
            <div className="flex items-center justify-between rounded-md border border-[#E2E6EC] p-3">
              <div>
                <p className="text-sm font-medium text-[#0F172A]">Return items to stock</p>
                <p className="text-xs text-[#64748B]">Records a matching stock movement entry.</p>
              </div>
              <Switch checked={restockItems} onCheckedChange={setRestockItems} />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setActionMode(null)}>Cancel</Button>
              <Button
                variant="destructive"
                disabled={reason.trim().length < 3 || voidMutation.isPending || refundMutation.isPending}
                onClick={() => (actionMode === 'refund' ? refundMutation.mutate() : voidMutation.mutate())}
              >
                {actionMode === 'refund' ? 'Confirm Refund' : 'Confirm Void'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
