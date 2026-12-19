import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { api } from '@/src/lib/api';
import { formatDateTime } from '@/shared/constants/index.ts';
import type { AuditLogEntry } from '@/shared/types/index.ts';
import { PageHeader, EmptyState, TableSkeleton } from '@/src/components/layout/PageHeader';
import { Input } from '@/src/components/ui/input';

export function AuditPage() {
  const [filter, setFilter] = useState('');
  const { data, isLoading } = useQuery({
    queryKey: ['audit-logs', filter],
    queryFn: () => api.get<AuditLogEntry[]>(`/api/admin/audit-logs${filter.trim() ? `?action=${encodeURIComponent(filter.trim())}` : ''}`),
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Audit Logs"
        description="Immutable security and operational ledger enforced by PostgreSQL database triggers."
      />

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#94A3B8]" />
        <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by action or entity..." className="pl-9 bg-white" />
      </div>

      {isLoading ? (
        <TableSkeleton rows={8} cols={5} />
      ) : (data ?? []).length === 0 ? (
        <EmptyState title="No audit entries found" description="Logins, product edits, stock adjustments, sales, voids, refunds, shifts, and admin changes appear here." />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[#E2E6EC] bg-white">
          <table className="w-full text-sm">
            <thead className="bg-[#F7F8FA] text-xs text-[#64748B]">
              <tr>
                <th className="px-4 py-3 text-left font-medium">Timestamp</th>
                <th className="px-4 py-3 text-left font-medium">Actor</th>
                <th className="px-4 py-3 text-left font-medium">Action</th>
                <th className="px-4 py-3 text-left font-medium">Entity</th>
                <th className="px-4 py-3 text-left font-medium">Metadata</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E6EC]">
              {(data ?? []).map((entry) => (
                <tr key={entry.id} className="hover:bg-[#F7F8FA]">
                  <td className="px-4 py-2.5 font-mono text-xs text-[#64748B] whitespace-nowrap">{formatDateTime(entry.createdAt)}</td>
                  <td className="px-4 py-2.5 text-xs text-[#334155] whitespace-nowrap">{entry.userEmail || 'System'}</td>
                  <td className="px-4 py-2.5 font-mono text-xs font-medium text-[#0F172A] whitespace-nowrap">{entry.action}</td>
                  <td className="px-4 py-2.5 text-xs text-[#475569] whitespace-nowrap">{entry.entityType}{entry.entityId ? ` · ${entry.entityId.slice(0, 8)}` : ''}</td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-[#64748B] max-w-xs truncate">{JSON.stringify(entry.metadata)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
