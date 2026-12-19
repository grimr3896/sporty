import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError } from '@/src/lib/api';
import { formatKES, formatDateOnly, EXPENSE_TYPES, EXPENSE_PAYMENT_METHODS } from '@/shared/constants/index.ts';
import type { ExpenseRecord, Supplier } from '@/shared/types/index.ts';
import { PageHeader, EmptyState, TableSkeleton } from '@/src/components/layout/PageHeader';
import { Button } from '@/src/components/ui/button';
import { Input, Select, Textarea } from '@/src/components/ui/input';
import { Label, Switch } from '@/src/components/ui/primitives';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/src/components/ui/dialog';
import { useAuth } from '@/src/context/AuthContext';

export function ExpensesPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    categoryId: '',
    supplierId: '',
    expenseType: 'operating',
    title: '',
    amount: '',
    paymentMethod: 'cash',
    referenceNumber: '',
    expenseDate: new Date().toISOString().slice(0, 10),
    notes: '',
    deductFromShift: true,
  });

  const expensesQuery = useQuery({ queryKey: ['expenses'], queryFn: () => api.get<ExpenseRecord[]>('/api/expenses') });
  const catsQuery = useQuery({ queryKey: ['expense-categories'], queryFn: () => api.get<Array<{ id: string; name: string }>>('/api/expenses/categories') });
  const suppliersQuery = useQuery({ queryKey: ['suppliers'], queryFn: () => api.get<Supplier[]>('/api/suppliers') });

  const createMutation = useMutation({
    mutationFn: () =>
      api.post('/api/expenses', {
        ...form,
        categoryId: form.categoryId || null,
        supplierId: form.supplierId || null,
        amount: Number(form.amount),
      }),
    onSuccess: () => {
      toast.success('Expense recorded in financial ledger.');
      setOpen(false);
      setForm({ ...form, title: '', amount: '', referenceNumber: '', notes: '' });
      void qc.invalidateQueries({ queryKey: ['expenses'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['shift-current'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Failed to record expense.'),
  });

  const total = (expensesQuery.data ?? []).reduce((sum, e) => sum + e.amount, 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Expenses & Cash Outflows"
        description="Operating expenses, supplier payments, and withdrawals linked directly to the financial ledger and active shifts."
        actions={
          hasPermission('expenses.manage') ? (
            <Button variant="amber" size="sm" onClick={() => setOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              Record Expense
            </Button>
          ) : undefined
        }
      />

      <div className="rounded-lg border border-[#E2E6EC] bg-white px-5 py-4 flex items-center justify-between">
        <span className="text-sm text-[#64748B]">Total Listed Expenses</span>
        <span className="font-mono text-lg font-semibold tabular-nums text-[#0F172A]">{formatKES(total)}</span>
      </div>

      {expensesQuery.isLoading ? (
        <TableSkeleton rows={6} cols={6} />
      ) : (expensesQuery.data ?? []).length === 0 ? (
        <EmptyState
          title="No expenses recorded"
          description="Track utilities, supplier payments, wages, and drawer withdrawals here."
          action={hasPermission('expenses.manage') ? <Button variant="amber" onClick={() => setOpen(true)}>Record First Expense</Button> : undefined}
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[#E2E6EC] bg-white">
          <table className="w-full text-sm">
            <thead className="bg-[#F7F8FA] text-xs text-[#64748B]">
              <tr>
                <th className="px-4 py-3 text-left font-medium">Date</th>
                <th className="px-4 py-3 text-left font-medium">Title</th>
                <th className="px-4 py-3 text-left font-medium">Category</th>
                <th className="px-4 py-3 text-left font-medium">Type</th>
                <th className="px-4 py-3 text-left font-medium">Method</th>
                <th className="px-4 py-3 text-right font-medium">Amount</th>
                <th className="px-4 py-3 text-left font-medium">Recorded By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E6EC]">
              {(expensesQuery.data ?? []).map((e) => (
                <tr key={e.id} className="hover:bg-[#F7F8FA]">
                  <td className="px-4 py-3 text-xs font-mono whitespace-nowrap">{formatDateOnly(e.expenseDate)}</td>
                  <td className="px-4 py-3 font-medium text-[#0F172A]">{e.title}</td>
                  <td className="px-4 py-3 text-[#475569]">{e.categoryName || '—'}</td>
                  <td className="px-4 py-3 text-xs capitalize text-[#475569]">{e.expenseType.replace('_', ' ')}</td>
                  <td className="px-4 py-3 text-xs uppercase text-[#475569]">{e.paymentMethod.replace('_', ' ')}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-[#B91C1C]">{formatKES(e.amount)}</td>
                  <td className="px-4 py-3 text-xs text-[#64748B] whitespace-nowrap">{e.recordedByName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record Expense</DialogTitle>
            <DialogDescription>Automatically creates a matching financial record without duplicates.</DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); createMutation.mutate(); }}>
            <div className="space-y-1">
              <Label>Title</Label>
              <Input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Electricity token, ice bags..." />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Amount (KES)</Label>
                <Input type="number" min="0.01" step="any" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className="font-mono" />
              </div>
              <div className="space-y-1">
                <Label>Date</Label>
                <Input type="date" required value={form.expenseDate} onChange={(e) => setForm({ ...form, expenseDate: e.target.value })} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Type</Label>
                <Select value={form.expenseType} onChange={(e) => setForm({ ...form, expenseType: e.target.value })}>
                  {EXPENSE_TYPES.map((t) => <option key={t} value={t}>{t.replace('_', ' ')}</option>)}
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Payment Method</Label>
                <Select value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}>
                  {EXPENSE_PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m.replace('_', ' ')}</option>)}
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Category</Label>
                <Select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
                  <option value="">Select category</option>
                  {(catsQuery.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Supplier (Optional)</Label>
                <Select value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })}>
                  <option value="">None</option>
                  {(suppliersQuery.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              </div>
            </div>
            <div className="space-y-1">
              <Label>Notes</Label>
              <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </div>
            {form.paymentMethod === 'cash' && (
              <div className="flex items-center justify-between rounded-md border border-[#E2E6EC] p-3">
                <div>
                  <p className="text-sm font-medium text-[#0F172A]">Deduct from open cashier shift</p>
                  <p className="text-xs text-[#64748B]">Updates expected closing cash immediately.</p>
                </div>
                <Switch checked={form.deductFromShift} onCheckedChange={(v) => setForm({ ...form, deductFromShift: v })} />
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" variant="amber" disabled={createMutation.isPending}>Save Expense</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
