import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, ApiError } from '@/src/lib/api';
import { formatKES, formatDateTime } from '@/shared/constants/index.ts';
import type { CashierShift } from '@/shared/types/index.ts';
import { PageHeader, EmptyState, TableSkeleton } from '@/src/components/layout/PageHeader';
import { Button } from '@/src/components/ui/button';
import { Input, Select, Textarea } from '@/src/components/ui/input';
import { Label } from '@/src/components/ui/primitives';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/src/components/ui/dialog';
import { useAuth } from '@/src/context/AuthContext';

export function ShiftsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();

  const [openingCash, setOpeningCash] = useState('0');
  const [closingCash, setClosingCash] = useState('');
  const [shiftNotes, setShiftNotes] = useState('');
  const [closeOpen, setCloseOpen] = useState(false);

  const [mvType, setMvType] = useState<'cash_in' | 'expense' | 'withdrawal' | 'float_topup'>('withdrawal');
  const [mvAmount, setMvAmount] = useState('');
  const [mvDesc, setMvDesc] = useState('');

  const [reconcileTarget, setReconcileTarget] = useState<CashierShift | null>(null);
  const [reconcileNotes, setReconcileNotes] = useState('');

  const currentQuery = useQuery({
    queryKey: ['shift-current'],
    queryFn: () => api.get<CashierShift | null>('/api/shifts/current'),
  });
  const historyQuery = useQuery({
    queryKey: ['shifts-history'],
    queryFn: () => api.get<CashierShift[]>('/api/shifts/history'),
  });

  function refresh() {
    void qc.invalidateQueries({ queryKey: ['shift-current'] });
    void qc.invalidateQueries({ queryKey: ['shifts-history'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
  }

  const openMutation = useMutation({
    mutationFn: () => api.post('/api/shifts/open', { openingCash: Number(openingCash || 0) }),
    onSuccess: () => {
      toast.success('Cashier shift opened.');
      setOpeningCash('0');
      refresh();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Unable to open shift.'),
  });

  const moveMutation = useMutation({
    mutationFn: () => api.post('/api/shifts/movements', { movementType: mvType, amount: Number(mvAmount), description: mvDesc }),
    onSuccess: () => {
      toast.success('Drawer cash movement recorded.');
      setMvAmount('');
      setMvDesc('');
      refresh();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Failed to record movement.'),
  });

  const closeMutation = useMutation({
    mutationFn: () => api.post('/api/shifts/close', { closingCash: Number(closingCash), notes: shiftNotes }),
    onSuccess: () => {
      toast.success('Shift closed and submitted for reconciliation.');
      setCloseOpen(false);
      setClosingCash('');
      setShiftNotes('');
      refresh();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Unable to close shift.'),
  });

  const reconcileMutation = useMutation({
    mutationFn: (approvalStatus: 'approved' | 'flagged') =>
      api.post(`/api/shifts/${reconcileTarget!.id}/reconcile`, { approvalStatus, reviewNotes: reconcileNotes }),
    onSuccess: () => {
      toast.success('Shift reconciliation updated.');
      setReconcileTarget(null);
      setReconcileNotes('');
      refresh();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Failed to reconcile shift.'),
  });

  const activeShift = currentQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cashier Shifts"
        description="Track opening float, cash/M-Pesa/card sales, drawer withdrawals, closing cash, and manager reconciliation approvals."
      />

      {activeShift ? (
        <div className="rounded-lg border border-[#E2E6EC] bg-white p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#0F172A]">Active Shift · {activeShift.shiftCode}</h2>
              <p className="text-xs text-[#64748B]">Opened {formatDateTime(activeShift.openedAt)} by {activeShift.cashierName}</p>
            </div>
            <Button variant="amber" onClick={() => { setClosingCash(String(activeShift.expectedCash)); setCloseOpen(true); }}>
              Close Shift
            </Button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-md bg-[#F7F8FA] p-3.5 border border-[#E2E6EC]">
              <p className="text-xs text-[#64748B]">Opening Float</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums">{formatKES(activeShift.openingCash)}</p>
            </div>
            <div className="rounded-md bg-[#F7F8FA] p-3.5 border border-[#E2E6EC]">
              <p className="text-xs text-[#64748B]">Cash Sales</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums">{formatKES(activeShift.totalCashSales)}</p>
            </div>
            <div className="rounded-md bg-[#F7F8FA] p-3.5 border border-[#E2E6EC]">
              <p className="text-xs text-[#64748B]">M-Pesa / Card</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums">{formatKES(activeShift.totalMpesaSales + activeShift.totalCardSales)}</p>
            </div>
            <div className="rounded-md bg-[#F7F8FA] p-3.5 border border-[#E2E6EC]">
              <p className="text-xs text-[#64748B]">Outflows</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-[#B91C1C]">{formatKES(activeShift.totalExpenses + activeShift.totalWithdrawals)}</p>
            </div>
            <div className="rounded-md bg-[#FEF3C7] p-3.5 border border-[#FDE68A]">
              <p className="text-xs text-[#92400E]">Expected Cash</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-[#92400E]">{formatKES(activeShift.expectedCash)}</p>
            </div>
          </div>

          <form
            className="grid gap-3 sm:grid-cols-12 items-end pt-2 border-t border-[#E2E6EC]"
            onSubmit={(e) => { e.preventDefault(); moveMutation.mutate(); }}
          >
            <div className="sm:col-span-3 space-y-1">
              <Label>Drawer Movement</Label>
              <Select value={mvType} onChange={(e) => setMvType(e.target.value as typeof mvType)}>
                <option value="withdrawal">Cash Withdrawal</option>
                <option value="expense">Petty Expense</option>
                <option value="float_topup">Float Top-Up</option>
                <option value="cash_in">Cash In</option>
              </Select>
            </div>
            <div className="sm:col-span-2 space-y-1">
              <Label>Amount (KES)</Label>
              <Input type="number" min="1" step="any" required value={mvAmount} onChange={(e) => setMvAmount(e.target.value)} className="font-mono" />
            </div>
            <div className="sm:col-span-5 space-y-1">
              <Label>Description</Label>
              <Input required value={mvDesc} onChange={(e) => setMvDesc(e.target.value)} placeholder="e.g. Safe drop, ice purchase..." />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" className="w-full" disabled={moveMutation.isPending}>Record</Button>
            </div>
          </form>
        </div>
      ) : (
        <div className="rounded-lg border border-[#E2E6EC] bg-white p-6">
          <h2 className="font-display text-base font-semibold text-[#0F172A]">Open New Shift</h2>
          <p className="mt-1 text-sm text-[#64748B]">Enter your opening cash drawer float to start tracking this register session.</p>
          <form className="mt-4 flex flex-col sm:flex-row gap-3 max-w-md" onSubmit={(e) => { e.preventDefault(); openMutation.mutate(); }}>
            <Input type="number" min="0" step="any" required value={openingCash} onChange={(e) => setOpeningCash(e.target.value)} placeholder="Opening Cash (KES)" className="font-mono" />
            <Button type="submit" variant="amber" disabled={openMutation.isPending}>Open Shift</Button>
          </form>
        </div>
      )}

      {/* History */}
      <div className="space-y-3">
        <h2 className="font-display text-base font-semibold text-[#0F172A]">Shift History &amp; Reconciliations</h2>
        {historyQuery.isLoading ? (
          <TableSkeleton rows={5} cols={6} />
        ) : (historyQuery.data ?? []).length === 0 ? (
          <EmptyState title="No shifts recorded yet" description="Opened and closed cashier shifts will appear here." />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[#E2E6EC] bg-white">
            <table className="w-full text-sm">
              <thead className="bg-[#F7F8FA] text-xs text-[#64748B]">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">Shift</th>
                  <th className="px-4 py-3 text-left font-medium">Cashier</th>
                  <th className="px-4 py-3 text-left font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Expected</th>
                  <th className="px-4 py-3 text-right font-medium">Actual</th>
                  <th className="px-4 py-3 text-right font-medium">Variance</th>
                  <th className="px-4 py-3 text-right font-medium">Review</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC]">
                {(historyQuery.data ?? []).map((s) => (
                  <tr key={s.id} className="hover:bg-[#F7F8FA]">
                    <td className="px-4 py-3">
                      <p className="font-mono font-medium text-[#0F172A]">{s.shiftCode}</p>
                      <p className="text-xs text-[#64748B]">{formatDateTime(s.openedAt)}</p>
                    </td>
                    <td className="px-4 py-3 text-[#334155]">{s.cashierName}</td>
                    <td className="px-4 py-3 text-xs capitalize text-[#475569]">{s.status}{s.approvalStatus ? ` · ${s.approvalStatus}` : ''}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{formatKES(s.expectedCash)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{s.closingCash !== null ? formatKES(s.closingCash) : '—'}</td>
                    <td className={`px-4 py-3 text-right font-mono tabular-nums font-medium ${
                      s.cashVariance === null ? 'text-[#64748B]' : s.cashVariance < 0 ? 'text-[#B91C1C]' : s.cashVariance > 0 ? 'text-[#15803D]' : 'text-[#0F172A]'
                    }`}>
                      {s.cashVariance !== null ? formatKES(s.cashVariance) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {hasPermission('shifts.reconcile') && s.status !== 'open' && (
                        <Button size="sm" variant="outline" onClick={() => { setReconcileTarget(s); setReconcileNotes(s.reviewNotes || ''); }}>
                          Review
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Dialog open={closeOpen} onOpenChange={setCloseOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Close Shift</DialogTitle>
            <DialogDescription>Expected cash in drawer: {formatKES(activeShift?.expectedCash)}</DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); closeMutation.mutate(); }}>
            <div className="space-y-1">
              <Label>Actual Counted Cash (KES)</Label>
              <Input type="number" min="0" step="any" required value={closingCash} onChange={(e) => setClosingCash(e.target.value)} className="font-mono" />
            </div>
            <div className="space-y-1">
              <Label>Closing Notes</Label>
              <Textarea value={shiftNotes} onChange={(e) => setShiftNotes(e.target.value)} placeholder="Explain any variance..." />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setCloseOpen(false)}>Cancel</Button>
              <Button type="submit" variant="amber" disabled={closeMutation.isPending}>Confirm Close</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(reconcileTarget)} onOpenChange={(open) => !open && setReconcileTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reconcile Shift {reconcileTarget?.shiftCode}</DialogTitle>
            <DialogDescription>
              Expected {formatKES(reconcileTarget?.expectedCash)} · Actual {formatKES(reconcileTarget?.closingCash)} · Variance {formatKES(reconcileTarget?.cashVariance)}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Administrator Notes</Label>
              <Textarea value={reconcileNotes} onChange={(e) => setReconcileNotes(e.target.value)} />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="destructive" onClick={() => reconcileMutation.mutate('flagged')}>Flag Variance</Button>
              <Button variant="amber" onClick={() => reconcileMutation.mutate('approved')}>Approve Reconciliation</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
