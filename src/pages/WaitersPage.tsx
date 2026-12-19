import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, FileText } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError } from '@/src/lib/api';
import { formatKES, formatDateTime } from '@/shared/constants/index.ts';
import type { WaiterSummary, WaiterTab, WaiterSettlement } from '@/shared/types/index.ts';
import type { PaymentMethod } from '@/shared/constants/index.ts';
import { PageHeader, EmptyState, TableSkeleton } from '@/src/components/layout/PageHeader';
import { Button } from '@/src/components/ui/button';
import { Input, Select } from '@/src/components/ui/input';
import { Label } from '@/src/components/ui/primitives';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/src/components/ui/dialog';
import { useAuth } from '@/src/context/AuthContext';

interface WaiterStatementResponse {
  waiter: { id: string; fullName: string; staffCode: string | null; phone: string | null; isActive: boolean };
  tabs: WaiterTab[];
  settlements: WaiterSettlement[];
}

export function WaitersPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();

  const [createOpen, setCreateOpen] = useState(false);
  const [waiterForm, setWaiterForm] = useState({ fullName: '', staffCode: '', phone: '', notes: '' });

  const [selectedWaiterId, setSelectedWaiterId] = useState<string | null>(null);
  const [settleTab, setSettleTab] = useState<WaiterTab | null>(null);
  const [settleAmount, setSettleAmount] = useState('');
  const [settleMethod, setSettleMethod] = useState<PaymentMethod>('cash');
  const [settleRef, setSettleRef] = useState('');

  const waitersQuery = useQuery({
    queryKey: ['waiters'],
    queryFn: () => api.get<WaiterSummary[]>('/api/waiters'),
  });

  const statementQuery = useQuery({
    queryKey: ['waiter-statement', selectedWaiterId],
    queryFn: () => api.get<WaiterStatementResponse>(`/api/waiters/${selectedWaiterId}/statement`),
    enabled: Boolean(selectedWaiterId),
  });

  const createWaiterMutation = useMutation({
    mutationFn: () => api.post('/api/waiters', waiterForm),
    onSuccess: () => {
      toast.success('Waiter registered for accountability tracking.');
      setCreateOpen(false);
      setWaiterForm({ fullName: '', staffCode: '', phone: '', notes: '' });
      void qc.invalidateQueries({ queryKey: ['waiters'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Failed to register waiter.'),
  });

  const settleMutation = useMutation({
    mutationFn: () =>
      api.post(`/api/waiters/${selectedWaiterId}/settlements`, {
        tabId: settleTab!.id,
        amount: Number(settleAmount),
        paymentMethod: settleMethod,
        referenceCode: settleRef || null,
      }),
    onSuccess: () => {
      toast.success('Settlement recorded.');
      setSettleTab(null);
      setSettleAmount('');
      setSettleRef('');
      void qc.invalidateQueries({ queryKey: ['waiters'] });
      void qc.invalidateQueries({ queryKey: ['waiter-statement', selectedWaiterId] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['shift-current'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Settlement failed.'),
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Waiter Accountability"
        description="Waiters do not have POS logins. Cashiers assign taken drinks to waiters and record partial or full settlements here."
        actions={
          hasPermission('waiters.manage') ? (
            <Button variant="amber" size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              Register Waiter
            </Button>
          ) : undefined
        }
      />

      {waitersQuery.isLoading ? (
        <TableSkeleton rows={5} cols={6} />
      ) : (waitersQuery.data ?? []).length === 0 ? (
        <EmptyState
          title="No waiters registered"
          description="Register waiters so cashiers can track outstanding drinks and settlements."
          action={hasPermission('waiters.manage') ? <Button variant="amber" onClick={() => setCreateOpen(true)}>Register First Waiter</Button> : undefined}
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[#E2E6EC] bg-white">
          <table className="w-full text-sm">
            <thead className="bg-[#F7F8FA] text-xs text-[#64748B]">
              <tr>
                <th className="px-4 py-3 text-left font-medium">Waiter</th>
                <th className="px-4 py-3 text-left font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Open Tabs</th>
                <th className="px-4 py-3 text-right font-medium">Total Taken</th>
                <th className="px-4 py-3 text-right font-medium">Total Settled</th>
                <th className="px-4 py-3 text-right font-medium">Outstanding</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E6EC]">
              {(waitersQuery.data ?? []).map((w) => (
                <tr key={w.id} className="hover:bg-[#F7F8FA]">
                  <td className="px-4 py-3">
                    <p className="font-medium text-[#0F172A]">{w.fullName}</p>
                    <p className="text-xs text-[#64748B] font-mono">{w.staffCode || 'No code'}{w.phone ? ` · ${w.phone}` : ''}</p>
                  </td>
                  <td className={`px-4 py-3 text-xs font-medium ${w.isActive ? 'text-[#15803D]' : 'text-[#64748B]'}`}>
                    {w.isActive ? 'Active' : 'Inactive'}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#475569]">{w.openTabCount}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#475569]">{formatKES(w.totalTaken)}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#15803D]">{formatKES(w.totalSettled)}</td>
                  <td className={`px-4 py-3 text-right font-mono tabular-nums font-semibold ${w.outstandingBalance > 0 ? 'text-[#B45309]' : 'text-[#0F172A]'}`}>
                    {formatKES(w.outstandingBalance)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button size="sm" variant="outline" onClick={() => setSelectedWaiterId(w.id)}>
                      <FileText className="h-3.5 w-3.5" />
                      Statement
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Register Waiter Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Register Waiter</DialogTitle>
            <DialogDescription>Accountability profile only — does not create a login account.</DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); createWaiterMutation.mutate(); }}>
            <div className="space-y-1">
              <Label>Full Name</Label>
              <Input required value={waiterForm.fullName} onChange={(e) => setWaiterForm({ ...waiterForm, fullName: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Staff Code</Label>
                <Input value={waiterForm.staffCode} onChange={(e) => setWaiterForm({ ...waiterForm, staffCode: e.target.value })} placeholder="W-01" />
              </div>
              <div className="space-y-1">
                <Label>Phone</Label>
                <Input value={waiterForm.phone} onChange={(e) => setWaiterForm({ ...waiterForm, phone: e.target.value })} placeholder="07..." />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button type="submit" variant="amber" disabled={createWaiterMutation.isPending}>Save Waiter</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Waiter Statement Drawer/Dialog */}
      <Dialog open={Boolean(selectedWaiterId)} onOpenChange={(open) => !open && setSelectedWaiterId(null)}>
        <DialogContent maxWidthClass="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{statementQuery.data?.waiter.fullName || 'Waiter Statement'}</DialogTitle>
            <DialogDescription>Open tabs, items taken, and settlement history.</DialogDescription>
          </DialogHeader>
          {statementQuery.isLoading ? (
            <TableSkeleton rows={4} cols={4} />
          ) : statementQuery.data ? (
            <div className="space-y-5">
              <div>
                <h4 className="font-display text-sm font-semibold text-[#0F172A] mb-2">Tabs</h4>
                {statementQuery.data.tabs.length === 0 ? (
                  <p className="text-xs text-[#64748B]">No tabs assigned yet.</p>
                ) : (
                  <div className="divide-y divide-[#E2E6EC] rounded-md border border-[#E2E6EC]">
                    {statementQuery.data.tabs.map((tab) => (
                      <div key={tab.id} className="p-3.5 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="font-mono text-xs font-medium text-[#0F172A]">{tab.receiptNumber}</span>
                            <span className="text-xs text-[#64748B]"> · {formatDateTime(tab.openedAt)}{tab.tableLabel ? ` · ${tab.tableLabel}` : ''}</span>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className={`text-xs font-medium capitalize ${tab.status === 'settled' ? 'text-[#15803D]' : tab.status === 'voided' ? 'text-[#B91C1C]' : 'text-[#B45309]'}`}>
                              {tab.status}
                            </span>
                            {hasPermission('waiters.settle') && tab.outstandingAmount > 0 && tab.status !== 'voided' && (
                              <Button
                                size="sm"
                                variant="amber"
                                onClick={() => {
                                  setSettleTab(tab);
                                  setSettleAmount(String(tab.outstandingAmount));
                                  setSettleMethod('cash');
                                  setSettleRef('');
                                }}
                              >
                                Settle ({formatKES(tab.outstandingAmount)})
                              </Button>
                            )}
                          </div>
                        </div>
                        <div className="text-xs text-[#475569]">
                          {tab.items.map((i) => `${i.quantity}× ${i.productName} (${i.sellingUnit})`).join(', ')}
                        </div>
                        <div className="flex gap-4 text-xs font-mono tabular-nums text-[#64748B]">
                          <span>Total: {formatKES(tab.totalAmount)}</span>
                          <span>Settled: {formatKES(tab.settledAmount)}</span>
                          <span className="text-[#0F172A] font-medium">Due: {formatKES(tab.outstandingAmount)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h4 className="font-display text-sm font-semibold text-[#0F172A] mb-2">Settlement History</h4>
                {statementQuery.data.settlements.length === 0 ? (
                  <p className="text-xs text-[#64748B]">No settlements recorded yet.</p>
                ) : (
                  <table className="w-full text-xs border border-[#E2E6EC] rounded-md overflow-hidden">
                    <thead className="bg-[#F7F8FA] text-[#64748B]">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">Date</th>
                        <th className="px-3 py-2 text-left font-medium">Receipt</th>
                        <th className="px-3 py-2 text-left font-medium">Method</th>
                        <th className="px-3 py-2 text-right font-medium">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E6EC]">
                      {statementQuery.data.settlements.map((s) => (
                        <tr key={s.id}>
                          <td className="px-3 py-2 font-mono">{formatDateTime(s.settledAt)}</td>
                          <td className="px-3 py-2 font-mono">{s.receiptNumber}</td>
                          <td className="px-3 py-2 uppercase">{s.paymentMethod}{s.referenceCode ? ` · ${s.referenceCode}` : ''}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-[#15803D]">{formatKES(s.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Settlement Dialog */}
      <Dialog open={Boolean(settleTab)} onOpenChange={(open) => !open && setSettleTab(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record Waiter Settlement</DialogTitle>
            <DialogDescription>
              Tab {settleTab?.receiptNumber} · Outstanding {formatKES(settleTab?.outstandingAmount)}
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); settleMutation.mutate(); }}>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Amount Paid (KES)</Label>
                <Input type="number" min="0.01" max={settleTab?.outstandingAmount} step="any" required value={settleAmount} onChange={(e) => setSettleAmount(e.target.value)} className="font-mono" />
              </div>
              <div className="space-y-1">
                <Label>Method</Label>
                <Select value={settleMethod} onChange={(e) => setSettleMethod(e.target.value as PaymentMethod)}>
                  <option value="cash">Cash</option>
                  <option value="mpesa">M-Pesa</option>
                  <option value="card">Card</option>
                </Select>
              </div>
            </div>
            <div className="space-y-1">
              <Label>Reference Code (M-Pesa / Card)</Label>
              <Input value={settleRef} onChange={(e) => setSettleRef(e.target.value)} placeholder="Optional" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setSettleTab(null)}>Cancel</Button>
              <Button type="submit" variant="amber" disabled={settleMutation.isPending}>Confirm Settlement</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
