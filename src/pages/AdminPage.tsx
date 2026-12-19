import React, { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError } from '@/src/lib/api';
import { ROLE_CODES } from '@/shared/constants/index.ts';
import type { BusinessSettings, ReceiptSettings } from '@/shared/types/index.ts';
import { PageHeader } from '@/src/components/layout/PageHeader';
import { Button } from '@/src/components/ui/button';
import { Input, Select } from '@/src/components/ui/input';
import { Label, Switch, Tabs, TabsList, TabsTrigger, TabsContent } from '@/src/components/ui/primitives';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/src/components/ui/dialog';
import { useAuth } from '@/src/context/AuthContext';

interface StaffRow {
  id: string;
  email: string;
  username: string;
  fullName: string;
  role: string;
  roleName: string;
  isActive: boolean;
}

export function AdminPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();

  const [userOpen, setUserOpen] = useState(false);
  const [userForm, setUserForm] = useState({
    fullName: '',
    email: '',
    username: '',
    phone: '',
    roleCode: 'CASHIER',
    password: '',
  });

  const [bizForm, setBizForm] = useState<BusinessSettings | null>(null);
  const [rcptForm, setRcptForm] = useState<ReceiptSettings | null>(null);

  const settingsQuery = useQuery({
    queryKey: ['admin-settings'],
    queryFn: () => api.get<{ business: BusinessSettings | null; receipt: ReceiptSettings | null }>('/api/admin/settings'),
  });
  const usersQuery = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => api.get<StaffRow[]>('/api/admin/users'),
    enabled: hasPermission('users.manage'),
  });
  const rolesQuery = useQuery({
    queryKey: ['admin-roles'],
    queryFn: () =>
      api.get<{
        roles: Array<{ id: string; code: string; name: string; permissionIds: string[] }>;
        permissions: Array<{ id: string; code: string; module: string; description: string }>;
      }>('/api/admin/roles'),
    enabled: hasPermission('users.manage'),
  });

  useEffect(() => {
    if (settingsQuery.data?.business && !bizForm) setBizForm(settingsQuery.data.business);
    if (settingsQuery.data?.receipt && !rcptForm) setRcptForm(settingsQuery.data.receipt);
  }, [settingsQuery.data, bizForm, rcptForm]);

  const createUser = useMutation({
    mutationFn: () => api.post('/api/admin/users', userForm),
    onSuccess: () => {
      toast.success('Staff account created.');
      setUserOpen(false);
      setUserForm({ fullName: '', email: '', username: '', phone: '', roleCode: 'CASHIER', password: '' });
      void qc.invalidateQueries({ queryKey: ['admin-users'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Failed to create user.'),
  });

  const toggleUserActive = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => api.put(`/api/admin/users/${id}`, { isActive }),
    onSuccess: () => {
      toast.success('Account status updated.');
      void qc.invalidateQueries({ queryKey: ['admin-users'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Update failed.'),
  });

  const saveBiz = useMutation({
    mutationFn: () => api.put('/api/admin/settings/business', bizForm),
    onSuccess: () => toast.success('Business settings saved.'),
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Failed to save settings.'),
  });

  const saveRcpt = useMutation({
    mutationFn: () => api.put('/api/admin/settings/receipt', rcptForm),
    onSuccess: () => toast.success('Receipt settings saved.'),
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Failed to save receipt settings.'),
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Users, Roles & Settings"
        description="Manage POS login accounts, role permissions, currency, tax, and receipt printing preferences."
      />

      <Tabs defaultValue={hasPermission('users.manage') ? 'users' : 'business'} className="space-y-4">
        <TabsList>
          {hasPermission('users.manage') && <TabsTrigger value="users">Staff Accounts</TabsTrigger>}
          {hasPermission('users.manage') && <TabsTrigger value="roles">Role Permissions</TabsTrigger>}
          <TabsTrigger value="business">Business Settings</TabsTrigger>
          <TabsTrigger value="receipt">Receipt Settings</TabsTrigger>
        </TabsList>

        {hasPermission('users.manage') && (
          <TabsContent value="users" className="space-y-4">
            <div className="flex justify-end">
              <Button variant="amber" size="sm" onClick={() => setUserOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                Add Staff User
              </Button>
            </div>
            <div className="overflow-x-auto rounded-lg border border-[#E2E6EC] bg-white">
              <table className="w-full text-sm">
                <thead className="bg-[#F7F8FA] text-xs text-[#64748B]">
                  <tr>
                    <th className="px-4 py-3 text-left font-medium">Name</th>
                    <th className="px-4 py-3 text-left font-medium">Email / Username</th>
                    <th className="px-4 py-3 text-left font-medium">Role</th>
                    <th className="px-4 py-3 text-left font-medium">Status</th>
                    <th className="px-4 py-3 text-right font-medium">Active</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E6EC]">
                  {(usersQuery.data ?? []).map((u) => (
                    <tr key={u.id}>
                      <td className="px-4 py-3 font-medium text-[#0F172A]">{u.fullName}</td>
                      <td className="px-4 py-3 text-xs font-mono text-[#475569]">{u.email} · {u.username}</td>
                      <td className="px-4 py-3 text-xs">{u.roleName}</td>
                      <td className={`px-4 py-3 text-xs font-medium ${u.isActive ? 'text-[#15803D]' : 'text-[#B91C1C]'}`}>{u.isActive ? 'Active' : 'Disabled'}</td>
                      <td className="px-4 py-3 text-right">
                        <Switch
                          checked={u.isActive}
                          onCheckedChange={(checked) => toggleUserActive.mutate({ id: u.id, isActive: checked })}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </TabsContent>
        )}

        {hasPermission('users.manage') && (
          <TabsContent value="roles">
            <div className="grid gap-4 md:grid-cols-2">
              {(rolesQuery.data?.roles ?? []).map((role) => (
                <div key={role.id} className="rounded-lg border border-[#E2E6EC] bg-white p-5 space-y-3">
                  <div>
                    <h3 className="font-display text-base font-semibold text-[#0F172A]">{role.name}</h3>
                    <p className="font-mono text-xs text-[#64748B]">{role.code}</p>
                  </div>
                  <p className="text-xs text-[#475569]">
                    {role.permissionIds.length} assigned permissions
                  </p>
                </div>
              ))}
            </div>
          </TabsContent>
        )}

        <TabsContent value="business">
          {bizForm && (
            <form
              className="rounded-lg border border-[#E2E6EC] bg-white p-6 space-y-4 max-w-2xl"
              onSubmit={(e) => { e.preventDefault(); saveBiz.mutate(); }}
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>Business Name</Label>
                  <Input required value={bizForm.businessName} onChange={(e) => setBizForm({ ...bizForm, businessName: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label>Currency Code</Label>
                  <Input required value={bizForm.currencyCode} onChange={(e) => setBizForm({ ...bizForm, currencyCode: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label>Phone</Label>
                  <Input value={bizForm.contactPhone ?? ''} onChange={(e) => setBizForm({ ...bizForm, contactPhone: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label>Email</Label>
                  <Input value={bizForm.contactEmail ?? ''} onChange={(e) => setBizForm({ ...bizForm, contactEmail: e.target.value })} />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label>Location</Label>
                  <Input value={bizForm.location ?? ''} onChange={(e) => setBizForm({ ...bizForm, location: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label>Tax Rate (%)</Label>
                  <Input type="number" step="0.01" min="0" max="100" value={bizForm.taxRatePercent} onChange={(e) => setBizForm({ ...bizForm, taxRatePercent: Number(e.target.value) })} className="font-mono" />
                </div>
                <div className="flex items-center justify-between pt-5">
                  <Label>Enable Tax</Label>
                  <Switch checked={bizForm.taxEnabled} onCheckedChange={(v) => setBizForm({ ...bizForm, taxEnabled: v })} />
                </div>
              </div>
              <Button type="submit" variant="amber" disabled={saveBiz.isPending}>Save Business Settings</Button>
            </form>
          )}
        </TabsContent>

        <TabsContent value="receipt">
          {rcptForm && (
            <form
              className="rounded-lg border border-[#E2E6EC] bg-white p-6 space-y-4 max-w-2xl"
              onSubmit={(e) => { e.preventDefault(); saveRcpt.mutate(); }}
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>Receipt Prefix</Label>
                  <Input required value={rcptForm.receiptPrefix} onChange={(e) => setRcptForm({ ...rcptForm, receiptPrefix: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label>Paper Width (mm)</Label>
                  <Select value={String(rcptForm.paperWidthMm)} onChange={(e) => setRcptForm({ ...rcptForm, paperWidthMm: Number(e.target.value) })}>
                    <option value="80">80mm Thermal</option>
                    <option value="58">58mm Thermal</option>
                  </Select>
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label>Header Message</Label>
                  <Input value={rcptForm.headerText ?? ''} onChange={(e) => setRcptForm({ ...rcptForm, headerText: e.target.value })} />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label>Footer Message</Label>
                  <Input value={rcptForm.footerText ?? ''} onChange={(e) => setRcptForm({ ...rcptForm, footerText: e.target.value })} />
                </div>
              </div>
              <Button type="submit" variant="amber" disabled={saveRcpt.isPending}>Save Receipt Settings</Button>
            </form>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={userOpen} onOpenChange={setUserOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Staff Account</DialogTitle>
            <DialogDescription>Only administrators and cashiers receive login accounts. Never create logins for waiters.</DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); createUser.mutate(); }}>
            <div className="space-y-1">
              <Label>Full Name</Label>
              <Input required value={userForm.fullName} onChange={(e) => setUserForm({ ...userForm, fullName: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Email</Label>
                <Input type="email" required value={userForm.email} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label>Username</Label>
                <Input required value={userForm.username} onChange={(e) => setUserForm({ ...userForm, username: e.target.value })} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Role</Label>
                <Select value={userForm.roleCode} onChange={(e) => setUserForm({ ...userForm, roleCode: e.target.value })}>
                  {ROLE_CODES.map((r) => <option key={r} value={r}>{r}</option>)}
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Password (min 8 chars)</Label>
                <Input type="password" required minLength={8} value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setUserOpen(false)}>Cancel</Button>
              <Button type="submit" variant="amber" disabled={createUser.isPending}>Create Account</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
