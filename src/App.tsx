import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { AuthProvider, useAuth } from '@/src/context/AuthContext';
import { AppLayout } from '@/src/components/layout/AppLayout';
import { LoginPage } from '@/src/pages/LoginPage';
import { DashboardPage } from '@/src/pages/DashboardPage';
import { PosPage } from '@/src/pages/PosPage';
import { SalesPage } from '@/src/pages/SalesPage';
import { InventoryPage } from '@/src/pages/InventoryPage';
import { WaitersPage } from '@/src/pages/WaitersPage';
import { ShiftsPage } from '@/src/pages/ShiftsPage';
import { ExpensesPage } from '@/src/pages/ExpensesPage';
import { ReportsPage } from '@/src/pages/ReportsPage';
import { AdminPage } from '@/src/pages/AdminPage';
import { AuditPage } from '@/src/pages/AuditPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 15_000,
      refetchOnWindowFocus: false,
    },
  },
});

function ProtectedRoutes() {
  const { user, loading, hasPermission } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F8FA]">
        <div className="text-center space-y-2">
          <p className="font-display text-lg font-semibold text-[#0F172A]">GALAXY INN</p>
          <p className="text-xs text-[#64748B]">Verifying session...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<LoginPage />} />
      </Routes>
    );
  }

  const defaultRoute = hasPermission('reports.dashboard') ? '/dashboard' : '/pos';

  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="/" element={<Navigate to={defaultRoute} replace />} />
        <Route path="/login" element={<Navigate to={defaultRoute} replace />} />
        <Route path="/dashboard" element={hasPermission('reports.dashboard') ? <DashboardPage /> : <Navigate to="/pos" replace />} />
        <Route path="/pos" element={hasPermission('pos.sell') ? <PosPage /> : <Navigate to={defaultRoute} replace />} />
        <Route path="/sales" element={hasPermission('sales.view') ? <SalesPage /> : <Navigate to={defaultRoute} replace />} />
        <Route path="/inventory" element={hasPermission('inventory.view') ? <InventoryPage /> : <Navigate to={defaultRoute} replace />} />
        <Route path="/waiters" element={hasPermission('waiters.view') ? <WaitersPage /> : <Navigate to={defaultRoute} replace />} />
        <Route path="/shifts" element={hasPermission('shifts.operate') ? <ShiftsPage /> : <Navigate to={defaultRoute} replace />} />
        <Route path="/expenses" element={hasPermission('expenses.view') ? <ExpensesPage /> : <Navigate to={defaultRoute} replace />} />
        <Route path="/reports" element={hasPermission('reports.sales') ? <ReportsPage /> : <Navigate to={defaultRoute} replace />} />
        <Route path="/admin" element={(hasPermission('settings.manage') || hasPermission('users.manage')) ? <AdminPage /> : <Navigate to={defaultRoute} replace />} />
        <Route path="/audit" element={hasPermission('audit.view') ? <AuditPage /> : <Navigate to={defaultRoute} replace />} />
        <Route path="*" element={<Navigate to={defaultRoute} replace />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <ProtectedRoutes />
          <Toaster position="top-right" richColors />
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}
