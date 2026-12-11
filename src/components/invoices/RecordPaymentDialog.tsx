"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney } from "@/lib/currency";
import { formatPeriod } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { INVOICE_METHODS, type InvoiceMethod } from "@/lib/invoicing";
import { manualMethodRequiresReference } from "@/lib/payments/methods";
import type { InvoiceMarkPaidInput } from "@/lib/schemas";
import type { Invoice } from "@/types/invoicing";

const toLocalDateInput = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

interface RecordPaymentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoice: Invoice | null;
  pending: boolean;
  onSubmit: (id: string, input: InvoiceMarkPaidInput) => Promise<void>;
}

export const RecordPaymentDialog = ({
  open,
  onOpenChange,
  invoice,
  pending,
  onSubmit,
}: RecordPaymentDialogProps) => {
  const t = useT();
  const [method, setMethod] = useState<InvoiceMethod>("M-Pesa");
  const [amount, setAmount] = useState("");
  const [paidDate, setPaidDate] = useState(() => toLocalDateInput(new Date()));
  const [description, setDescription] = useState("");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (open) {
      const outstanding = invoice ? Math.max(0, invoice.amountDue - (invoice.amountPaid ?? 0)) : 0;
      setMethod(invoice?.method ?? "M-Pesa");
      setAmount(invoice ? String(outstanding) : "");
      setPaidDate(toLocalDateInput(new Date()));
      setDescription("");
      setReference("");
      setNotes(invoice?.notes ?? "");
    }
  }, [open, invoice]);

  const outstanding = invoice ? Math.max(0, invoice.amountDue - (invoice.amountPaid ?? 0)) : 0;
  const parsedAmount = Number(amount);
  const amountInvalid = amount.trim() === "" || !Number.isFinite(parsedAmount) || parsedAmount <= 0;
  const amountExceeds = !amountInvalid && parsedAmount > outstanding;

  const handleSubmit = async () => {
    if (!invoice) return;
    try {
      await onSubmit(invoice._id, {
        method,
        amount: amountInvalid ? undefined : parsedAmount,
        paidAt: paidDate ? new Date(`${paidDate}T00:00:00`).toISOString() : undefined,
        description: description.trim() || undefined,
        reference: reference.trim() || undefined,
        notes: notes.trim() || undefined,
      });
    } catch {
      // the parent has already surfaced the failure via toast
    }
  };

  const showReferenceHint = manualMethodRequiresReference(method);
  const referenceRequired = manualMethodRequiresReference(method) && reference.trim() === "";

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <T>{"Record payment"}</T>
          </DialogTitle>
          <DialogDescription>
            {invoice
              ? t("Record a payment against {number} ({period}).", {
                  number: invoice.invoiceNumber,
                  period: t(formatPeriod(invoice.period)),
                })
              : t("Record a payment against this invoice.")}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="payment-amount">
              <T>{"Amount"}</T>
            </Label>
            <Input
              id="payment-amount"
              type="number"
              min={0}
              max={outstanding}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              <T>{"Outstanding balance:"}</T> {formatMoney(outstanding, invoice?.currency)}
              <T>{". Enter a smaller amount to record a partial payment."}</T>
            </p>
            {amountExceeds && (
              <p className="text-xs text-destructive">
                <T>{"Amount exceeds the outstanding balance of"}</T>{" "}
                {formatMoney(outstanding, invoice?.currency)}.
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label>
              <T>{"Payment method"}</T>
            </Label>
            <Select value={method} onValueChange={(v) => setMethod(v as InvoiceMethod)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {INVOICE_METHODS.map((m) => (
                  <SelectItem key={m} value={m}>
                    <T>{m}</T>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="payment-date">
              <T>{"Date"}</T>
            </Label>
            {/* Never before the invoice, never in the future (decision PAY-3). */}
            <Input
              id="payment-date"
              type="date"
              value={paidDate}
              min={invoice?.issuedAt ? toLocalDateInput(new Date(invoice.issuedAt)) : undefined}
              max={toLocalDateInput(new Date())}
              onChange={(e) => setPaidDate(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="payment-description">
              <T>{"Description (optional)"}</T>
            </Label>
            <Textarea
              id="payment-description"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="payment-reference">
              <T>{"Reference"}</T> <T>{showReferenceHint ? "(required)" : "(optional)"}</T>
            </Label>
            <Input
              id="payment-reference"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
            {showReferenceHint && (
              <p className="text-xs text-muted-foreground">
                {method === "Cash"
                  ? t("Enter the receipt number you gave for this cash payment.")
                  : t(
                      "Enter the {method} transaction reference, for example the M-Pesa confirmation code.",
                      {
                        method: t(method),
                      },
                    )}
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="payment-notes">
              <T>{"Notes"}</T>
            </Label>
            <Textarea
              id="payment-notes"
              rows={2}
              placeholder={t("Optional notes about this payment…")}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            className="rounded-full"
            disabled={pending}
            onClick={() => onOpenChange(false)}
          >
            <T>{"Cancel"}</T>
          </Button>
          <Button
            className="rounded-full"
            disabled={pending || referenceRequired || amountInvalid || amountExceeds}
            onClick={handleSubmit}
          >
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            <T>{"Record payment"}</T>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
