"use client";

import { FileDown, Printer } from "lucide-react";
import { useEffect, useState } from "react";
import { T } from "@/components/i18n/T";
import { LINE_WORD } from "@/components/invoices/InvoiceExtras";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuth } from "@/hooks/use-auth";
import { formatMoney } from "@/lib/currency";
import { formatDate, formatPeriod } from "@/lib/format";
import type { Invoice } from "@/types/invoicing";

interface ReceiptDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoice: Invoice | null;
}

export const ReceiptDialog = ({ open, onOpenChange, invoice }: ReceiptDialogProps) => {
  const { user } = useAuth();

  const serviceFeeAmount = invoice?.serviceChargeAmount ?? 0;
  const rentAmount =
    invoice?.rentAmount ?? Math.max(0, (invoice?.amountDue ?? 0) - serviceFeeAmount);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <T>{"Receipt"}</T>
          </DialogTitle>
        </DialogHeader>
        {invoice && (
          <div className="space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">
                <T>{"Invoice"}</T>
              </span>
              <span className="font-medium">{invoice.invoiceNumber}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">
                <T>{"Period"}</T>
              </span>
              <span className="font-medium">{formatPeriod(invoice.period)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">
                <T>{"Tenant"}</T>
              </span>
              <span className="font-medium">{user?.name ?? invoice.tenantId}</span>
            </div>
            {serviceFeeAmount > 0 && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">
                    <T>{"Rent"}</T>
                  </span>
                  <span className="font-medium">{formatMoney(rentAmount, invoice.currency)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">
                    <T>{"Service fee"}</T>
                  </span>
                  <span className="font-medium">
                    {formatMoney(serviceFeeAmount, invoice.currency)}
                  </span>
                </div>
              </>
            )}
            {(invoice.lines ?? []).map((line, i) => (
              <div key={`${line.kind}-${i}`} className="flex items-center justify-between">
                <span className="text-muted-foreground">
                  <T>{LINE_WORD[line.kind] ?? line.label}</T>
                </span>
                <span className="font-medium">{formatMoney(line.amount, invoice.currency)}</span>
              </div>
            ))}
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">
                <T>{"Invoice amount"}</T>
              </span>
              <span className="font-medium">
                {formatMoney(invoice.amountDue, invoice.currency)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">
                <T>{"Amount received"}</T>
              </span>
              <span className="font-medium">
                {formatMoney(
                  Math.min(invoice.amountDue, invoice.amountPaid ?? 0),
                  invoice.currency,
                )}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">
                <T>{"Paid"}</T>
              </span>
              <span>{invoice.paidAt ? formatDate(invoice.paidAt) : "—"}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">
                <T>{"Method"}</T>
              </span>
              <span>
                <T>{invoice.method ?? "—"}</T>
              </span>
            </div>
            {invoice.paymentReference && (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">
                  <T>{"Reference"}</T>
                </span>
                <span className="font-medium">{invoice.paymentReference}</span>
              </div>
            )}
            {invoice.paymentDescription && (
              <div className="flex items-start justify-between gap-6">
                <span className="text-muted-foreground">
                  <T>{"Description"}</T>
                </span>
                <span className="text-right">{invoice.paymentDescription}</span>
              </div>
            )}
            <ReceiptLinks invoiceId={invoice._id} />
            {invoice.notes && (
              <div className="flex items-start justify-between gap-6">
                <span className="text-muted-foreground">
                  <T>{"Notes"}</T>
                </span>
                <span className="text-right">{invoice.notes}</span>
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" className="rounded-full" onClick={() => onOpenChange(false)}>
            <T>{"Close"}</T>
          </Button>
          <Button className="rounded-full" onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            <T>{"Print receipt"}</T>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** INV-9: the invoice and each payment's receipt as PDFs (tenant side). */
function ReceiptLinks({ invoiceId }: { invoiceId: string }) {
  const [receipts, setReceipts] = useState<
    Array<{ id: string; receiptNumber: string; status: string }>
  >([]);
  useEffect(() => {
    let ignore = false;
    fetch(`/api/v1/tenant/me/invoices/${invoiceId}/receipts`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : { data: [] }))
      .then((json) => !ignore && setReceipts(Array.isArray(json.data) ? json.data : []))
      .catch(() => undefined);
    return () => {
      ignore = true;
    };
  }, [invoiceId]);
  const link = "inline-flex items-center gap-1 text-sm font-medium text-primary underline";
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2 border-t border-border pt-3">
      <a href={`/api/v1/invoices/${invoiceId}/pdf`} target="_blank" rel="noopener" className={link}>
        <FileDown className="h-4 w-4" aria-hidden="true" />
        <T>{"Invoice (PDF)"}</T>
      </a>
      {receipts
        .filter((r) => r.status === "recorded")
        .map((r) => (
          <a
            key={r.id}
            href={`/api/v1/invoice-payments/${r.id}/receipt`}
            target="_blank"
            rel="noopener"
            className={link}
          >
            <FileDown className="h-4 w-4" aria-hidden="true" />
            {r.receiptNumber}
          </a>
        ))}
    </div>
  );
}
