import React, { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  ReceiptText,
  Users,
  Clock,
  Wallet,
  BarChart3,
  Settings,
  ShieldCheck,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import { cn } from '@/src/lib/utils';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  permission?: string;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, permission: 'reports.dashboard' },
  { to: '/pos', label: 'POS Register', icon: ShoppingCart, permission: 'pos.sell' },
  { to: '/sales', label: 'Sales', icon: ReceiptText, permission: 'sales.view' },
  { to: '/inventory', label: 'Inventory', icon: Package, permission: 'inventory.view' },
  { to: '/waiters', label: 'Waiters', icon: Users, permission: 'waiters.view' },
  { to: '/shifts', label: 'Cashier Shifts', icon: Clock, permission: 'shifts.operate' },
  { to: '/expenses', label: 'Expenses', icon: Wallet, permission: 'expenses.view' },
  { to: '/reports', label: 'Reports', icon: BarChart3, permission: 'reports.sales' },
  { to: '/admin', label: 'Users & Settings', icon: Settings, permission: 'settings.manage' },
  { to: '/audit', label: 'Audit Logs', icon: ShieldCheck, permission: 'audit.view' },
];

export function AppLayout() {
  const { user, logout, hasPermission } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const location = useLocation();

  const visibleItems = NAV_ITEMS.filter((item) => {
    if (!item.permission) return true;
    if (item.to === '/admin') return hasPermission('settings.manage') || hasPermission('users.manage');
    return hasPermission(item.permission);
  });

  const currentItem = visibleItems.find((i) => location.pathname.startsWith(i.to));

  return (
    <div className="flex min-h-screen bg-[#F7F8FA] text-[#0F172A]">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#0F172A]/40 lg:hidden no-print"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-60 flex-col border-r border-[#1E293B] bg-[#0F172A] text-[#E2E8F0] transition-transform duration-200 lg:static lg:translate-x-0 no-print',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex h-14 items-center justify-between px-5 border-b border-[#1E293B]">
          <NavLink
            to={hasPermission('reports.dashboard') ? '/dashboard' : '/pos'}
            className="font-display text-base font-semibold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            GALAXY INN
          </NavLink>
          <button
            type="button"
            aria-label="Close navigation"
            className="rounded p-1 text-[#94A3B8] hover:text-white lg:hidden"
            onClick={() => setSidebarOpen(false)}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-0.5">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0',
                    isActive
                      ? 'bg-[#B45309] text-white'
                      : 'text-[#CBD5E1] hover:bg-[#1E293B] hover:text-white',
                  )
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-[#1E293B] p-4">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-white">{user?.fullName}</p>
            <p className="truncate text-xs text-[#94A3B8]">{user?.roleName}</p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-md border border-[#334155] px-3 py-2 text-xs font-medium text-[#E2E8F0] transition-colors hover:bg-[#1E293B] whitespace-nowrap shrink-0"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-[#E2E6EC] bg-white px-4 sm:px-6 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation"
              className="rounded-md p-2 text-[#475569] hover:bg-[#F1F5F9] lg:hidden"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-[#64748B] whitespace-nowrap shrink-0">Galaxy Inn</span>
              <span className="text-[#CBD5E1]" aria-hidden="true">/</span>
              <span className="font-medium text-[#0F172A] truncate">
                {currentItem?.label ?? 'Workspace'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs text-[#64748B] shrink-0">
            <span className="hidden sm:inline whitespace-nowrap">{user?.email}</span>
            <span aria-hidden="true" className="hidden sm:inline text-[#CBD5E1]">·</span>
            <span className="font-medium text-[#0F172A] whitespace-nowrap">{user?.roleName}</span>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6">
          <div className="mx-auto w-full max-w-[1400px]">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
