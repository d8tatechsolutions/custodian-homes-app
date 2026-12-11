"use client";

import { CheckCircle2, CreditCard, Download, Loader2, Smartphone, Wallet } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { TitleCell } from "@/components/common/TitleCell";
import { DashboardShell } from "@/components/DashboardShell";
import { T } from "@/components/i18n/T";
import { ChargeDetails } from "@/components/invoices/ChargeDetails";
import { InvoiceExtras } from "@/components/invoices/InvoiceExtras";
import { ReceiptDialog } from "@/components/invoices/ReceiptDialog";
import { ConversionNote } from "@/components/payments/ConversionNote";
import { MyDeposits } from "@/components/payments/MyDeposits";
import { SearchInput } from "@/components/SearchInput";
import { StatCard } from "@/components/StatCard";
import { Badge } from "@/components/ui/badge";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { DashNavItem } from "@/config/dashboardNav";
import {
  type PaymentQuote,
  QuoteChangedError,
  useMyInvoiceMutations,
  useMyInvoices,
} from "@/hooks/use-my-invoices";
import { formatMoney, formatTotals, sumByCurrency } from "@/lib/currency";
import { formatDate, formatPeriod } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import {
  type DerivedInvoiceStatus,
  INVOICE_METHODS,
  type InvoiceMethod,
  invoiceStatusLabel,
  isOpenInvoiceStatus,
} from "@/lib/invoicing";
import { manualMethodRequiresReference } from "@/lib/payments/methods";
import { COUNTRIES, DEFAULT_COUNTRY, isValidMobile, toE164 } from "@/lib/phone";
import { isUserFacingError } from "@/lib/public-error";
import { matchesQuery } from "@/lib/search";
import type { Invoice } from "@/types/invoicing";

const statusClass: Record<DerivedInvoiceStatus, string> = {
  paid: "bg-success/15 text-success",
  pending: "bg-warning/15 text-warning",
  new: "bg-warning/15 text-warning",
  overdue: "bg-destructive/15 text-destructive",
  draft: "bg-muted text-muted-foreground",
  void: "bg-muted text-muted-foreground",
};

type Tab = "upcoming" | "history";

/** Rent invoices and receipts: tenants, and members who used to rent (decision 2026-12-03). */
export function AccountPayments({ roleName, nav }: { roleName: string; nav: DashNavItem[] }) {
  const t = useT();
  const { invoices, refetch } = useMyInvoices();
  const { markOwnPaid, quotePayment, initiatePay, initiateMpesa, checkPaymentReference, pending } =
    useMyInvoiceMutations();
  // Bills in another currency: the converted amount, shown before paying.
  const [mpesaQuote, setMpesaQuote] = useState<PaymentQuote | null>(null);
  const [cardConfirm, setCardConfirm] = useState<{ invoice: Invoice; quote: PaymentQuote } | null>(
    null,
  );
  const [tab, setTab] = useState<Tab>("upcoming");
  const [query, setQuery] = useState("");
  const [paying, setPaying] = useState<Invoice | null>(null);
  const [method, setMethod] = useState<InvoiceMethod>("M-Pesa");
  const [reference, setReference] = useState("");
  const [receipt, setReceipt] = useState<Invoice | null>(null);

  // M-Pesa STK flow: collect a phone number, send the push, then poll the
  // status route until the tenant approves (or the attempt fails / lapses).
  const [mpesaInvoice, setMpesaInvoice] = useState<Invoice | null>(null);
  const [mpesaDial, setMpesaDial] = useState(DEFAULT_COUNTRY.dial);
  const [mpesaNational, setMpesaNational] = useState("");
  const [mpesaPhase, setMpesaPhase] = useState<"form" | "waiting">("form");
  const mpesaAbort = useRef(false);

  // Callback return: the "Pay online" flow redirects the browser to Paystack
  // and back to this page with ?reference=<id>. Verify server-side (the
  // webhook may have lost the round-trip) and toast the outcome, then strip
  // the query params so a refresh/re-share does not re-verify.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reference = params.get("reference");
    if (!reference) return;
    void (async () => {
      try {
        const result = await checkPaymentReference(reference);
        if (result.invoice?.status === "paid") {
          toast.success(t("Payment confirmed"), {
            description: t("Payment of {amount} received.", {
              amount: formatMoney(result.payment.amountMinor / 100, result.payment.currency),
            }),
          });
          refetch();
        } else {
          toast.error(t("Payment not confirmed yet"), {
            description: t("We could not confirm your payment — it may still be processing."),
          });
        }
      } catch (err) {
        const message = isUserFacingError(err) ? err.message : t("Something went wrong");
        toast.error(t("Could not verify payment"), { description: message });
      } finally {
        window.history.replaceState({}, "", window.location.pathname);
      }
    })();
  }, [checkPaymentReference, refetch, t]);

  const upcoming = useMemo(
    () => invoices.filter((i) => isOpenInvoiceStatus(i.status) || i.status === "overdue"),
    [invoices],
  );
  const history = useMemo(() => invoices.filter((i) => i.status === "paid"), [invoices]);
  // Each currency apart (client decision 2026-12-11).
  const paidTotals = sumByCurrency(
    history,
    (i) => Math.min(i.amountDue, i.amountPaid ?? 0),
    (i) => i.currency,
  );
  const nextDue = upcoming.slice().sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];

  const tabRows = tab === "history" ? history : upcoming;
  const rows = tabRows.filter((invoice) =>
    matchesQuery(
      query,
      invoice.period,
      invoice.invoiceNumber,
      invoice.status,
      invoiceStatusLabel(invoice.status),
    ),
  );

  const confirmPayment = async () => {
    if (!paying) return;
    try {
      await markOwnPaid(paying._id, {
        method,
        reference: reference.trim() || undefined,
      });
      toast.success(t("Payment recorded"), {
        description: t("Payment recorded for {number} via {method}.", {
          number: paying.invoiceNumber,
          method: t(method),
        }),
      });
      setPaying(null);
      refetch();
    } catch (err) {
      const message = isUserFacingError(err) ? err.message : t("Something went wrong");
      toast.error(t("Could not mark invoice as paid"), { description: message });
    }
  };

  const handlePayOnline = async (invoice: Invoice, confirmed?: PaymentQuote) => {
    try {
      // A bill the card checkout can't charge in its own currency is converted:
      // the tenant sees the amount first and confirms it.
      const quote = confirmed ?? (await quotePayment(invoice._id, "paystack"));
      if (quote.fx && !confirmed) {
        setCardConfirm({ invoice, quote });
        return;
      }
      await initiatePay(invoice._id, quote.fx ? quote.chargeMinor : undefined);
      // initiatePay redirects the browser to the Paystack checkout on success.
    } catch (err) {
      if (err instanceof QuoteChangedError && err.quote) {
        setCardConfirm({ invoice, quote: err.quote });
      }
      const message = isUserFacingError(err) ? err.message : t("Something went wrong");
      toast.error(t("Could not start online payment"), { description: message });
    }
  };

  const openMpesa = (invoice: Invoice) => {
    setMpesaDial(DEFAULT_COUNTRY.dial);
    setMpesaNational("");
    setMpesaPhase("form");
    setMpesaQuote(null);
    setMpesaInvoice(invoice);
    void quotePayment(invoice._id, "mpesa")
      .then(setMpesaQuote)
      .catch((err) => {
        const message = isUserFacingError(err) ? err.message : t("Something went wrong");
        toast.error(t("Could not start M-Pesa payment"), { description: message });
      });
  };

  const closeMpesa = () => {
    mpesaAbort.current = true;
    setMpesaInvoice(null);
    setMpesaQuote(null);
    setMpesaPhase("form");
    setMpesaNational("");
    setMpesaDial(DEFAULT_COUNTRY.dial);
  };

  // Polls the status route (which queries Daraja) for up to ~2 minutes. Stops
  // early on a settled invoice or a definitive failure; a transient network
  // error just retries on the next tick.
  const pollMpesa = async (reference: string) => {
    mpesaAbort.current = false;
    for (let attempt = 0; attempt < 24 && !mpesaAbort.current; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5000));
      if (mpesaAbort.current) return;
      try {
        const result = await checkPaymentReference(reference);
        if (mpesaAbort.current) return;
        if (result.invoice?.status === "paid") {
          toast.success(t("Payment confirmed"), {
            description: t("Payment of {amount} received.", {
              amount: formatMoney(result.payment.amountMinor / 100, result.payment.currency),
            }),
          });
          refetch();
          closeMpesa();
          return;
        }
        if (result.payment.status === "failed") {
          toast.error(t("M-Pesa payment failed"), {
            description: t("The request was declined or cancelled. You can try again."),
          });
          closeMpesa();
          return;
        }
      } catch {
        // Transient — keep polling while the prompt is still live.
      }
    }
    if (!mpesaAbort.current) {
      toast.info(t("Still waiting on M-Pesa"), {
        description: t("We have not received the confirmation yet. Check this bill again shortly."),
      });
      closeMpesa();
    }
  };

  const handlePayMpesa = async () => {
    if (!mpesaInvoice) return;
    const phone = toE164(mpesaDial, mpesaNational);
    if (!isValidMobile(phone)) {
      toast.error(t("Enter a valid phone number"), {
        description: t("Use the number registered to your M-Pesa account."),
      });
      return;
    }
    try {
      const result = await initiateMpesa(
        mpesaInvoice._id,
        phone,
        mpesaQuote?.fx ? mpesaQuote.chargeMinor : undefined,
      );
      setMpesaPhase("waiting");
      void pollMpesa(result.reference);
    } catch (err) {
      if (err instanceof QuoteChangedError && err.quote) setMpesaQuote(err.quote);
      const message = isUserFacingError(err) ? err.message : t("Something went wrong");
      toast.error(t("Could not start M-Pesa payment"), { description: message });
    }
  };

  useEffect(() => {
    return () => {
      mpesaAbort.current = true;
    };
  }, []);

  return (
    <DashboardShell
      roleName={roleName}
      nav={nav}
      title={t("Payments")}
      subtitle="Track your rent and bills, and settle them offline."
    >
      <div className="grid gap-4 md:grid-cols-2">
        <StatCard
          label="Next payment"
          value={
            nextDue
              ? formatMoney(
                  Math.max(0, nextDue.amountDue - (nextDue.amountPaid ?? 0)),
                  nextDue.currency,
                )
              : "—"
          }
          hint={
            nextDue
              ? `${t(formatPeriod(nextDue.period))} · ${nextDue.invoiceNumber}`
              : "Nothing due"
          }
          icon={Wallet}
        />
        <StatCard label="Paid to date" value={formatTotals(paidTotals)} icon={CheckCircle2} />
      </div>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
        <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
          <TabsList>
            <TabsTrigger value="upcoming">
              <T>{"Upcoming"}</T>
            </TabsTrigger>
            <TabsTrigger value="history">
              <T>{"History"}</T>
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder={t("Search bills…")}
          className="w-full sm:w-56"
        />
      </div>

      <div className="mt-6">
        {rows.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
            <Wallet className="mx-auto h-8 w-8 text-muted-foreground" />
            <h3 className="mt-3 font-display text-xl">
              <T>{"Nothing here"}</T>
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              <T>
                {tabRows.length > 0
                  ? "No bills match your search."
                  : tab === "history"
                    ? "You have no past payments yet."
                    : "All bills are settled."}
              </T>
            </p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>
                    <T>{"Bill"}</T>
                  </TableHead>
                  <TableHead>
                    <T>{tab === "history" ? "Paid" : "Balance due"}</T>
                  </TableHead>
                  <TableHead>
                    <T>{"Due"}</T>
                  </TableHead>
                  <TableHead>
                    <T>{"Status"}</T>
                  </TableHead>
                  <TableHead className="text-right">
                    <T>{"Actions"}</T>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((invoice) => (
                  <TableRow key={invoice._id}>
                    <TableCell>
                      <TitleCell
                        detail={{
                          title: t(formatPeriod(invoice.period)),
                          subtitle: invoice.invoiceNumber,
                          fields: [
                            { label: "Invoice", value: invoice.invoiceNumber },
                            { label: "Status", value: invoiceStatusLabel(invoice.status) },
                            {
                              label: "Amount due",
                              value: formatMoney(invoice.amountDue, invoice.currency),
                            },
                            {
                              label: "Paid",
                              value: formatMoney(invoice.amountPaid ?? 0, invoice.currency),
                            },
                            {
                              label: "Balance",
                              value: formatMoney(
                                Math.max(0, invoice.amountDue - (invoice.amountPaid ?? 0)),
                                invoice.currency,
                              ),
                            },
                            {
                              label: "Due date",
                              value: new Date(invoice.dueDate).toLocaleDateString(undefined, {
                                month: "short",
                                day: "numeric",
                                year: "numeric",
                              }),
                            },
                          ],
                        }}
                      >
                        {t(formatPeriod(invoice.period))}
                      </TitleCell>
                      <p className="text-xs text-muted-foreground">{invoice.invoiceNumber}</p>
                    </TableCell>
                    <TableCell className="font-medium">
                      <div>
                        {tab === "history"
                          ? formatMoney(
                              Math.min(invoice.amountDue, invoice.amountPaid ?? 0),
                              invoice.currency,
                            )
                          : formatMoney(
                              Math.max(0, invoice.amountDue - (invoice.amountPaid ?? 0)),
                              invoice.currency,
                            )}
                      </div>
                      {(invoice.serviceChargeAmount ?? 0) > 0 && (
                        <div className="mt-1 space-y-0.5 text-[11px] font-normal text-muted-foreground">
                          <div>
                            <T>{"Rent"}</T>{" "}
                            {formatMoney(
                              invoice.rentAmount ??
                                Math.max(0, invoice.amountDue - (invoice.serviceChargeAmount ?? 0)),
                              invoice.currency,
                            )}
                          </div>
                          <div>
                            <T>{"Service fee"}</T>{" "}
                            {formatMoney(invoice.serviceChargeAmount ?? 0, invoice.currency)}
                          </div>
                        </div>
                      )}
                      <InvoiceExtras invoice={invoice} />
                      <ChargeDetails invoice={invoice} side="tenant" onChanged={refetch} />
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {formatDate(invoice.dueDate)}
                    </TableCell>
                    <TableCell>
                      <Badge className={`${statusClass[invoice.status]} hover:opacity-100`}>
                        {t(invoiceStatusLabel(invoice.status))}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      {invoice.status === "paid" ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="rounded-full text-muted-foreground"
                          onClick={() => setReceipt(invoice)}
                        >
                          <Download className="h-4 w-4" />
                          <T>{"Receipt"}</T>
                        </Button>
                      ) : invoice.amountPaid === 0 &&
                        (isOpenInvoiceStatus(invoice.status) || invoice.status === "overdue") ? (
                        <div className="flex flex-wrap justify-end gap-2">
                          {(invoice.online?.paystack ?? true) && (
                            <Button
                              size="sm"
                              className="rounded-full"
                              disabled={pending}
                              onClick={() => {
                                void handlePayOnline(invoice);
                              }}
                            >
                              <CreditCard className="h-4 w-4" />
                              <T>{"Pay online"}</T>
                            </Button>
                          )}
                          {invoice.online?.mpesa && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="rounded-full"
                              disabled={pending}
                              onClick={() => openMpesa(invoice)}
                            >
                              <Smartphone className="h-4 w-4" />
                              <T>{"Pay with M-Pesa"}</T>
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            size="sm"
                            className="rounded-full"
                            disabled={pending}
                            onClick={() => {
                              setMethod(invoice.method ?? "M-Pesa");
                              setReference("");
                              setPaying(invoice);
                            }}
                          >
                            <Wallet className="h-4 w-4" />
                            <T>{"Mark paid"}</T>
                          </Button>
                        </div>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          className="rounded-full"
                          disabled={pending}
                          onClick={() => {
                            setMethod(invoice.method ?? "M-Pesa");
                            setReference("");
                            setPaying(invoice);
                          }}
                        >
                          <Wallet className="h-4 w-4" />
                          <T>{"Mark paid"}</T>
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      <Dialog open={paying !== null} onOpenChange={(open) => !open && setPaying(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <T>{"Settle bill"}</T>
            </DialogTitle>
            <DialogDescription>
              {paying?.invoiceNumber
                ? t("Mark {number} as paid. Your landlord can verify this offline.", {
                    number: paying.invoiceNumber,
                  })
                : t("Mark this bill as paid. Your landlord can verify this offline.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <div className="text-sm font-medium text-muted-foreground">
              <T>{"Payment method"}</T>
            </div>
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
          {manualMethodRequiresReference(method) && (
            <div className="space-y-2">
              <Label htmlFor="tenant-payment-reference">
                <T>{"Transaction reference"}</T>
              </Label>
              <Input
                id="tenant-payment-reference"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder={
                  method === "M-Pesa" ? t("e.g. QK12ABC3XY") : t("Bank slip or transfer reference")
                }
              />
              <p className="text-xs text-muted-foreground">
                <T>{"Required for"}</T> <T>{method}</T>{" "}
                <T>{"so your landlord can reconcile the payment."}</T>
              </p>
            </div>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              className="rounded-full"
              disabled={pending}
              onClick={() => setPaying(null)}
            >
              <T>{"Cancel"}</T>
            </Button>
            <Button
              className="rounded-full"
              disabled={
                pending || (manualMethodRequiresReference(method) && reference.trim() === "")
              }
              onClick={confirmPayment}
            >
              <CreditCard className="h-4 w-4" />
              <T>{"Confirm payment"}</T>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={cardConfirm !== null} onOpenChange={(open) => !open && setCardConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <T>{"Pay online"}</T>
            </DialogTitle>
            <DialogDescription>
              {t("This bill is in {from}. Online card payments are charged in {to}.", {
                from: cardConfirm?.quote.invoiceCurrency ?? "",
                to: cardConfirm?.quote.chargeCurrency ?? "",
              })}
            </DialogDescription>
          </DialogHeader>
          <ConversionNote quote={cardConfirm?.quote ?? null} />
          <DialogFooter>
            <Button variant="outline" className="rounded-full" onClick={() => setCardConfirm(null)}>
              <T>{"Cancel"}</T>
            </Button>
            <Button
              className="rounded-full"
              disabled={pending || !cardConfirm}
              onClick={() => {
                if (!cardConfirm) return;
                const { invoice, quote } = cardConfirm;
                setCardConfirm(null);
                void handlePayOnline(invoice, quote);
              }}
            >
              <CreditCard className="h-4 w-4" />
              {cardConfirm
                ? t("Pay {amount}", {
                    amount: formatMoney(
                      cardConfirm.quote.chargeAmount,
                      cardConfirm.quote.chargeCurrency,
                    ),
                  })
                : null}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={mpesaInvoice !== null}
        onOpenChange={(open) => {
          if (!open) closeMpesa();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <T>{"Pay with M-Pesa"}</T>
            </DialogTitle>
            <DialogDescription>
              {mpesaPhase === "waiting"
                ? t("Approve the request on your phone to complete the payment.")
                : mpesaInvoice?.invoiceNumber
                  ? t("We will send an STK prompt to your phone for {number}.", {
                      number: mpesaInvoice.invoiceNumber,
                    })
                  : t("We will send an STK prompt to your phone for this bill.")}
            </DialogDescription>
          </DialogHeader>

          {mpesaPhase === "waiting" ? (
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
              <p className="font-medium">
                <T>{"Check your phone"}</T>
              </p>
              <p className="text-sm text-muted-foreground">
                <T>{"Enter your M-Pesa PIN on the prompt to pay"}</T>{" "}
                {mpesaQuote
                  ? formatMoney(mpesaQuote.chargeAmount, mpesaQuote.chargeCurrency)
                  : formatMoney(
                      Math.max(0, (mpesaInvoice?.amountDue ?? 0) - (mpesaInvoice?.amountPaid ?? 0)),
                      mpesaInvoice?.currency,
                    )}
                <T>{". This page updates automatically once it is confirmed."}</T>
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="mpesa-phone">
                <T>{"M-Pesa phone number"}</T>
              </Label>
              <div className="flex gap-2">
                <Select value={mpesaDial} onValueChange={setMpesaDial}>
                  <SelectTrigger className="w-36">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {COUNTRIES.map((country) => (
                      <SelectItem key={country.code} value={country.dial}>
                        {country.name} ({country.dial})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  id="mpesa-phone"
                  inputMode="tel"
                  value={mpesaNational}
                  onChange={(e) => setMpesaNational(e.target.value)}
                  placeholder="712 345 678"
                />
              </div>
              <p className="text-xs text-muted-foreground">
                <T>{"Use the number registered to your M-Pesa account."}</T>
              </p>
              <ConversionNote quote={mpesaQuote} />
            </div>
          )}

          <DialogFooter>
            {mpesaPhase === "waiting" ? (
              <Button variant="outline" className="rounded-full" onClick={closeMpesa}>
                <T>{"Close"}</T>
              </Button>
            ) : (
              <>
                <Button variant="outline" className="rounded-full" onClick={closeMpesa}>
                  <T>{"Cancel"}</T>
                </Button>
                <Button
                  className="rounded-full"
                  disabled={
                    pending ||
                    toE164(mpesaDial, mpesaNational) === "" ||
                    ((mpesaInvoice?.currency ?? "KES") !== "KES" && !mpesaQuote)
                  }
                  onClick={() => {
                    void handlePayMpesa();
                  }}
                >
                  <Smartphone className="h-4 w-4" />
                  <T>{"Send request"}</T>
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ReceiptDialog
        open={receipt !== null}
        onOpenChange={(open) => !open && setReceipt(null)}
        invoice={receipt}
      />
      <MyDeposits />
    </DashboardShell>
  );
}
