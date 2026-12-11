"use client";

import {
  Banknote,
  CalendarPlus,
  CheckCircle2,
  CircleDollarSign,
  Clock,
  Loader2,
  Plus,
  Receipt,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import { SearchInput } from "@/components/SearchInput";
import { StatCard } from "@/components/StatCard";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { DashNavItem } from "@/config/dashboardNav";
import { moneyFigure, periodCollected, useAmounts } from "@/hooks/use-amounts";
import { useInvoiceMutations, useStaffInvoices } from "@/hooks/use-invoices";
import { formatPeriod } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { currentPeriod, invoiceStatusLabel, isOpenInvoiceStatus } from "@/lib/invoicing";
import { isUserFacingError } from "@/lib/public-error";
import type { InvoiceInput, InvoiceMarkPaidInput, InvoiceUpdate } from "@/lib/schemas";
import { matchesQuery } from "@/lib/search";
import type { Invoice } from "@/types/invoicing";
import { GenerateMonthDialog } from "./GenerateMonthDialog";
import { InvoiceFormDialog } from "./InvoiceFormDialog";
import { InvoicePaymentsDialog } from "./InvoicePaymentsDialog";
import { InvoiceTable } from "./InvoiceTable";
import { PaymentsToReview } from "./PaymentsToReview";
import { RecordPaymentDialog } from "./RecordPaymentDialog";
import { VoidConfirmDialog } from "./VoidConfirmDialog";

export type StatusTab = "all" | "draft" | "unpaid" | "overdue" | "paid" | "void";

const STATUS_TABS: { key: StatusTab; label: string }[] = [
  { key: "all", label: "All" },
  { key: "draft", label: "Draft" },
  { key: "unpaid", label: "Unpaid" },
  { key: "overdue", label: "Overdue" },
  { key: "paid", label: "Paid" },
  { key: "void", label: "Void" },
];

/** Whether an invoice belongs to a status tab (unpaid = issued, not yet past due). */
export function matchesStatusTab(status: string, tab: StatusTab): boolean {
  if (tab === "all") return true;
  if (tab === "unpaid") return isOpenInvoiceStatus(status);
  return status === tab;
}

interface InvoicesManagerProps {
  nav: DashNavItem[];
  roleName: string;
  canManage: boolean;
  isStaffScope?: boolean;
  tenantScope?: boolean;
  tenantNames?: Record<string, string>;
}

export const InvoicesManager = (props: InvoicesManagerProps) => {
  const t = useT();
  const { canManage, roleName, tenantNames } = props;
  const [period, setPeriod] = useState(currentPeriod());
  const { invoices, loading, error, refetch } = useStaffInvoices({ period });
  const { amounts, loading: amountsLoading, error: amountsError } = useAmounts({ period });
  const {
    createInvoice,
    updateInvoice,
    markPaid,
    voidInvoice,
    issueInvoice,
    duplicateInvoice,
    deleteInvoice,
    generate,
    pending,
  } = useInvoiceMutations();

  const [tab, setTab] = useState<StatusTab>("all");
  const [query, setQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<Invoice | null>(null);
  const [recording, setRecording] = useState<Invoice | null>(null);
  const [voiding, setVoiding] = useState<Invoice | null>(null);
  // Every payment on an invoice, and the ones to review (decisions PAY-1/2/4/6).
  const [paymentsFor, setPaymentsFor] = useState<Invoice | null>(null);
  const [reviewKey, setReviewKey] = useState(0);
  const openPaymentsById = async (invoiceId: string) => {
    const known = invoices.find((i) => i._id === invoiceId);
    if (known) return setPaymentsFor(known);
    const res = await fetch(`/api/v1/invoices/${invoiceId}`, { cache: "no-store" }).catch(
      () => null,
    );
    const json = res?.ok ? await res.json().catch(() => ({})) : {};
    if (json.data) setPaymentsFor(json.data as Invoice);
  };
  const [deleting, setDeleting] = useState<Invoice | null>(null);
  const [generateOpen, setGenerateOpen] = useState(false);

  const counts = Object.fromEntries(
    STATUS_TABS.map(({ key }) => [
      key,
      invoices.filter((i) => matchesStatusTab(i.status, key)).length,
    ]),
  ) as Record<StatusTab, number>;

  const visible = useMemo(
    () =>
      invoices
        .filter((i) => matchesStatusTab(i.status, tab))
        .filter((i) =>
          matchesQuery(
            query,
            i.invoiceNumber,
            i.period,
            invoiceStatusLabel(i.status),
            tenantNames?.[i.tenantId],
          ),
        ),
    [invoices, tab, query, tenantNames],
  );

  const billed = amounts.rentBilled;
  const collected = amounts.rentCollected;
  const openCount = amounts.openInvoiceCount;
  const collectionRate = billed > 0 ? Math.round((collected / billed) * 100) : 0;
  const byPeriod = amounts.byPeriod;
  const statsLoading = amountsLoading;

  const openCreate = () => {
    setEditing(null);
    setCreateOpen(true);
  };

  const openEdit = (invoice: Invoice) => {
    setEditing(invoice);
    setCreateOpen(true);
  };

  const handleSubmitInvoice = async (
    input: InvoiceInput | InvoiceUpdate,
    editingInvoice?: Invoice | null,
  ) => {
    try {
      if (editingInvoice) {
        await updateInvoice(editingInvoice._id, input as InvoiceUpdate);
        toast.success(t("Draft saved"), {
          description: t("The draft for {period} was updated.", {
            period: t(formatPeriod(editingInvoice.period)),
          }),
        });
      } else {
        const created = await createInvoice(input as InvoiceInput);
        toast.success(created.status === "draft" ? t("Draft saved") : t("Invoice issued"), {
          description:
            created.status === "draft"
              ? t("It gets its number when you issue it.")
              : t("{number} is now Unpaid.", { number: created.invoiceNumber }),
        });
      }
      setCreateOpen(false);
      refetch();
    } catch (err) {
      const message = isUserFacingError(err) ? err.message : t("Something went wrong");
      toast.error(editingInvoice ? t("Could not update invoice") : t("Could not create invoice"), {
        description: message,
      });
    }
  };

  const handleMarkPaid = async (id: string, input: InvoiceMarkPaidInput) => {
    try {
      const saved = await markPaid(id, input);
      if (saved.pendingConfirmation) {
        toast.success(t("Recorded. It counts once the owner or manager confirms it."));
      } else {
        toast.success(t("Payment recorded"), {
          description: t("Recorded via {method}.", {
            method: t(input.method ?? "the selected method"),
          }),
        });
      }
      setReviewKey((k) => k + 1);
      setRecording(null);
      refetch();
    } catch (err) {
      const message = isUserFacingError(err) ? err.message : t("Something went wrong");
      toast.error(t("Could not record payment"), { description: message });
    }
  };

  const handleVoid = async (id: string) => {
    try {
      await voidInvoice(id);
      toast.success(t("Invoice voided"), {
        description: t("The invoice was removed from billing."),
      });
      setVoiding(null);
      refetch();
    } catch (err) {
      const message = isUserFacingError(err) ? err.message : t("Something went wrong");
      toast.error(t("Could not void invoice"), { description: message });
    }
  };

  const handleIssue = async (invoice: Invoice) => {
    try {
      const issued = await issueInvoice(invoice._id);
      toast.success(t("Invoice issued"), {
        description: t("{number} is now Unpaid.", { number: issued.invoiceNumber }),
      });
      refetch();
    } catch (err) {
      const message = isUserFacingError(err) ? err.message : t("Something went wrong");
      toast.error(t("Could not issue invoice"), { description: message });
    }
  };

  const handleDuplicate = async (invoice: Invoice) => {
    try {
      // The copy is billed for the month currently selected on this page.
      await duplicateInvoice(invoice._id, period);
      toast.success(t("Draft created"), {
        description: t("Copied as a draft for {period}.", { period: t(formatPeriod(period)) }),
      });
      refetch();
    } catch (err) {
      const message = isUserFacingError(err) ? err.message : t("Something went wrong");
      toast.error(t("Could not duplicate invoice"), { description: message });
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    try {
      await deleteInvoice(deleting._id);
      toast.success(t("Draft deleted"), {
        description: t("The draft for {period} was removed.", {
          period: t(formatPeriod(deleting.period)),
        }),
      });
      setDeleting(null);
      refetch();
    } catch (err) {
      const message = isUserFacingError(err) ? err.message : t("Failed to delete invoice");
      toast.error(t("Could not delete draft"), { description: message });
    }
  };

  const handleGenerate = async (period: string) => {
    try {
      const result = await generate(period);
      toast.success(t("Invoices generated"), {
        description: t("{created} created, {skipped} skipped for {period}.", {
          created: result.created,
          skipped: result.skipped,
          period: t(formatPeriod(period)),
        }),
      });
      setGenerateOpen(false);
      refetch();
      return result;
    } catch (err) {
      const message = isUserFacingError(err) ? err.message : t("Something went wrong");
      toast.error(t("Could not generate invoices"), { description: message });
      throw err;
    }
  };

  const renderActions = (invoice: Invoice) => {
    if (invoice.status === "paid") {
      return (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="text-xs text-muted-foreground">
            <T>{invoice.method ?? "Paid"}</T>
          </span>
          <Button size="sm" variant="outline" onClick={() => setPaymentsFor(invoice)}>
            <T>{"Payments"}</T>
          </Button>
        </div>
      );
    }
    if (invoice.status === "void") {
      return (
        <span className="text-xs text-muted-foreground">
          <T>{"Voided"}</T>
        </span>
      );
    }
    if (!canManage) return null;
    // Drafts are templates: edit, issue, copy or delete. They are never paid directly.
    if (invoice.status === "draft") {
      return (
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="outline" onClick={() => openEdit(invoice)}>
            <T>{"Edit"}</T>
          </Button>
          <Button
            size="sm"
            className="rounded-full"
            disabled={pending}
            onClick={() => void handleIssue(invoice)}
          >
            <T>{"Issue"}</T>
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => void handleDuplicate(invoice)}
          >
            <T>{"Duplicate"}</T>
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="text-destructive hover:text-destructive"
            onClick={() => setDeleting(invoice)}
          >
            <T>{"Delete"}</T>
          </Button>
        </div>
      );
    }
    // Issued (Unpaid / Overdue): record a payment, see payments, or void.
    return (
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="outline" onClick={() => setPaymentsFor(invoice)}>
          <T>{"Payments"}</T>
        </Button>
        <Button size="sm" className="rounded-full" onClick={() => setRecording(invoice)}>
          <Plus className="h-4 w-4" />
          <T>{"Record"}</T>
        </Button>
        <Button size="sm" variant="outline" onClick={() => setVoiding(invoice)}>
          <T>{"Void"}</T>
        </Button>
      </div>
    );
  };

  const canCreate = canManage && roleName !== "Caretaker";

  return (
    <>
      {canManage && (
        <div className="mb-6">
          <PaymentsToReview
            refreshKey={reviewKey}
            onOpenInvoice={(invoiceId) => void openPaymentsById(invoiceId)}
          />
        </div>
      )}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-border bg-card p-4 shadow-soft">
        <div className="space-y-1.5">
          <div className="text-sm font-medium text-muted-foreground">
            <T>{"Rent period"}</T>
          </div>
          <Input
            type="month"
            value={period}
            onChange={(event) => setPeriod(event.target.value)}
            className="w-44"
          />
        </div>
        <p className="max-w-md text-xs text-muted-foreground">
          <T>{"Contracted, billed, collected and outstanding are for"}</T> {formatPeriod(period)}
          <T>{". Potential and occupied rent are current monthly snapshots."}</T>
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 [&>*:last-child:nth-child(odd)]:col-span-2 md:grid-cols-3 md:[&>*:last-child:nth-child(odd)]:col-span-1">
        <StatCard
          label="Potential Monthly Rent"
          value={statsLoading ? "…" : moneyFigure(amounts, "potentialMonthlyRent")}
          hint="Rent if all rentable units were occupied"
          icon={Banknote}
        />
        <StatCard
          label="Occupied Monthly Rent"
          value={statsLoading ? "…" : moneyFigure(amounts, "occupiedMonthlyRent")}
          hint={`${amounts.occupiedUnitCount} occupied units · current rent settings`}
          icon={Banknote}
        />
        <StatCard
          label="Contracted Rent"
          value={statsLoading ? "…" : moneyFigure(amounts, "contractedRent")}
          hint={`${formatPeriod(period)} · active leases, prorated`}
          icon={Receipt}
        />
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <StatCard
          label="Billed"
          value={statsLoading ? "…" : moneyFigure(amounts, "rentBilled")}
          hint={`${amounts.invoiceCount} invoices for ${formatPeriod(period)}`}
          icon={Banknote}
        />
        <StatCard
          label="Collected"
          value={statsLoading ? "…" : moneyFigure(amounts, "rentCollected")}
          hint={`${collectionRate}% of billed`}
          icon={CheckCircle2}
        />
        <StatCard
          label="Outstanding"
          value={statsLoading ? "…" : moneyFigure(amounts, "rentOutstanding")}
          hint={`${openCount} open`}
          icon={Clock}
        />
      </div>

      {amountsError && (
        <p className="mt-4 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {amountsError}
        </p>
      )}

      <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
        <Tabs value={tab} onValueChange={(v) => setTab(v as StatusTab)}>
          <TabsList>
            {STATUS_TABS.map(({ key, label }) => (
              <TabsTrigger key={key} value={key}>
                <T>{label ?? ""}</T>
                <span className="ml-1.5 text-xs text-muted-foreground">{counts[key]}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={t("Search invoices…")}
            className="w-full sm:w-56"
          />
          {canCreate && (
            <Button className="rounded-full" onClick={openCreate}>
              <Plus className="h-4 w-4" />
              <T>{"Create invoice"}</T>
            </Button>
          )}
          {canManage && (
            <Button
              variant="outline"
              className="rounded-full"
              onClick={() => setGenerateOpen(true)}
            >
              <CalendarPlus className="h-4 w-4" />
              <T>{"Generate month"}</T>
            </Button>
          )}
        </div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <section className="rounded-2xl border border-border bg-card p-6 shadow-soft lg:col-span-2">
          <h3 className="font-display text-lg font-semibold">
            <T>{"Invoices for"}</T> {formatPeriod(period)}
          </h3>
          <div className="mt-4">
            {loading ? (
              <p className="text-muted-foreground">
                <T>{"Loading invoices…"}</T>
              </p>
            ) : error ? (
              <p className="text-destructive">{error}</p>
            ) : visible.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
                <CircleDollarSign className="mx-auto h-8 w-8 text-muted-foreground" />
                <h3 className="mt-3 font-display text-xl">
                  <T>{"No invoices here"}</T>
                </h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  <T>
                    {"Nothing matches this view. Try another status, period or generate a month."}
                  </T>
                </p>
              </div>
            ) : (
              <InvoiceTable
                invoices={visible}
                tenantNames={tenantNames}
                renderActions={renderActions}
              />
            )}
          </div>
        </section>

        <section className="rounded-2xl border border-border bg-card p-6 shadow-soft">
          <h3 className="font-display text-lg font-semibold">
            <T>{"Payments by rent period"}</T>
          </h3>
          <div className="mt-4 space-y-3 text-sm">
            {byPeriod.length === 0 && (
              <p className="text-muted-foreground">
                <T>{"No data yet."}</T>
              </p>
            )}
            {byPeriod.map((row) => (
              <button
                key={row.period}
                type="button"
                onClick={() => setPeriod(row.period)}
                className={`flex w-full items-center justify-between border-b border-border pb-2 text-left last:border-0 ${
                  row.period === period ? "text-primary" : ""
                }`}
              >
                <div>
                  <p className="font-medium">{formatPeriod(row.period)}</p>
                  <p className="text-xs text-muted-foreground">
                    {Math.round((row.collected / Math.max(row.billed, 1)) * 100)}
                    <T>{"% of billed ·"}</T> {row.open} <T>{"open"}</T>
                  </p>
                </div>
                <p className="font-medium">{periodCollected(row, amounts.currency)}</p>
              </button>
            ))}
          </div>
        </section>
      </div>

      {createOpen && (
        <InvoiceFormDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          invoice={editing}
          pending={pending}
          onSubmit={handleSubmitInvoice}
        />
      )}

      <RecordPaymentDialog
        open={recording !== null}
        onOpenChange={(next) => {
          if (!next) setRecording(null);
        }}
        invoice={recording}
        pending={pending}
        onSubmit={handleMarkPaid}
      />

      {paymentsFor && (
        <InvoicePaymentsDialog
          invoice={paymentsFor}
          onClose={() => setPaymentsFor(null)}
          onChanged={() => {
            setReviewKey((k) => k + 1);
            refetch();
          }}
        />
      )}

      <VoidConfirmDialog
        open={voiding !== null}
        onOpenChange={(next) => {
          if (!next) setVoiding(null);
        }}
        invoice={voiding}
        pending={pending}
        onConfirm={handleVoid}
      />

      <GenerateMonthDialog
        open={generateOpen}
        onOpenChange={setGenerateOpen}
        pending={pending}
        onSubmit={handleGenerate}
      />

      <AlertDialog
        open={deleting !== null}
        onOpenChange={(next) => {
          if (!pending && !next) setDeleting(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <T>{"Delete this draft?"}</T>
            </AlertDialogTitle>
            <AlertDialogDescription>
              <T>{"Only draft invoices can be deleted. This cannot be undone."}</T>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>
              <T>{"Cancel"}</T>
            </AlertDialogCancel>
            <Button variant="destructive" disabled={pending} onClick={handleDelete}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" />}
              <T>{"Delete draft"}</T>
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};
