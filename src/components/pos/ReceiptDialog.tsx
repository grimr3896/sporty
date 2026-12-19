import React from 'react';
import { Printer } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/src/components/ui/dialog';
import { Button } from '@/src/components/ui/button';
import { formatKES, formatDateTime } from '@/shared/constants/index.ts';
import type { Sale } from '@/shared/types/index.ts';

interface ReceiptDialogProps {
  sale: Sale | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ReceiptDialog({ sale, open, onOpenChange }: ReceiptDialogProps) {
  if (!sale) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent maxWidthClass="max-w-md">
        <DialogHeader className="no-print">
          <DialogTitle>Sale Receipt</DialogTitle>
          <DialogDescription>
            {sale.receiptNumber} · {formatDateTime(sale.createdAt)}
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-md border border-[#E2E6EC] bg-white p-5 font-mono text-xs text-[#0F172A]">
          <div className="text-center border-b border-dashed border-[#CBD5E1] pb-3">
            <p className="font-display text-base font-semibold tracking-tight text-[#0F172A]">GALAXY INN</p>
            <p className="text-[11px] text-[#64748B] mt-0.5">Lounge &amp; Spirits Hospitality</p>
            <p className="mt-2 tabular-nums font-medium">{sale.receiptNumber}</p>
            <p className="text-[11px] text-[#64748B]">{formatDateTime(sale.createdAt)}</p>
          </div>

          <div className="py-3 space-y-1 border-b border-dashed border-[#CBD5E1] text-[11px]">
            <div className="flex justify-between">
              <span className="text-[#64748B]">Cashier</span>
              <span>{sale.cashierName}</span>
            </div>
            {sale.waiterName && (
              <div className="flex justify-between">
                <span className="text-[#64748B]">Waiter</span>
                <span>{sale.waiterName}</span>
              </div>
            )}
            {sale.tableLabel && (
              <div className="flex justify-between">
                <span className="text-[#64748B]">Table</span>
                <span>{sale.tableLabel}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-[#64748B]">Status</span>
              <span className="capitalize">{sale.status.replace('_', ' ')}</span>
            </div>
          </div>

          <div className="py-3 space-y-2 border-b border-dashed border-[#CBD5E1]">
            {(sale.items ?? []).map((item) => (
              <div key={item.id} className="flex justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-medium">{item.productName}</p>
                  <p className="text-[11px] text-[#64748B] tabular-nums">
                    {item.quantity} {item.sellingUnit} × {formatKES(item.unitPrice)}
                  </p>
                </div>
                <span className="tabular-nums shrink-0">{formatKES(item.lineTotal)}</span>
              </div>
            ))}
          </div>

          <div className="py-3 space-y-1 border-b border-dashed border-[#CBD5E1] tabular-nums">
            <div className="flex justify-between text-[#475569]">
              <span>Subtotal</span>
              <span>{formatKES(sale.subtotal)}</span>
            </div>
            {sale.discountTotal > 0 && (
              <div className="flex justify-between text-[#475569]">
                <span>Discount</span>
                <span>-{formatKES(sale.discountTotal)}</span>
              </div>
            )}
            {sale.taxTotal > 0 && (
              <div className="flex justify-between text-[#475569]">
                <span>Tax</span>
                <span>{formatKES(sale.taxTotal)}</span>
              </div>
            )}
            <div className="flex justify-between pt-1.5 text-sm font-semibold text-[#0F172A]">
              <span>Total</span>
              <span>{formatKES(sale.totalAmount)}</span>
            </div>
          </div>

          {(sale.payments ?? []).length > 0 && (
            <div className="py-3 space-y-1 border-b border-dashed border-[#CBD5E1] tabular-nums">
              {(sale.payments ?? []).map((p) => (
                <div key={p.id} className="flex justify-between text-[11px]">
                  <span className="uppercase">{p.paymentMethod}{p.referenceCode ? ` · ${p.referenceCode}` : ''}</span>
                  <span>{formatKES(p.amount)}</span>
                </div>
              ))}
              {sale.changeGiven > 0 && (
                <div className="flex justify-between text-[11px] text-[#64748B]">
                  <span>Change Given</span>
                  <span>{formatKES(sale.changeGiven)}</span>
                </div>
              )}
            </div>
          )}

          <p className="pt-3 text-center text-[11px] text-[#64748B]">
            Thank you for visiting Galaxy Inn.
          </p>
        </div>

        <div className="flex justify-end gap-2 no-print">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            Print Receipt
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
