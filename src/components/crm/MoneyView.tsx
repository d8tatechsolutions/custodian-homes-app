"use client";

import { AlertTriangle, Banknote, Download, FileUp, Lock, Plus, Wallet } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { type DataColumn, DataTable } from "@/components/common/DataTable";
import { LoadError } from "@/components/common/LoadError";
import { T } from "@/components/i18n/T";
import { StatCard } from "@/components/StatCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { MoneyOverview, ReceiptListItem, StatementMatch } from "@/lib/crm/money";
import type { AgingBuckets } from "@/lib/crm/money-rules";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import { crmSend, todayEat, useCrm, useCrmData } from "./crm-client";
import { Choice, day, Field, FormDialog, Loading, money, Section, useAction } from "./crm-ui";

type Overview = MoneyOverview & {
  books: { closedThrough: string | null; closes: { through: string; at: string }[] };
};
type Match = Omit<StatementMatch, "paidOn">;

const AGING: [keyof AgingBuckets, string][] = [
  ["d1_30", "1–30 days"],
  ["d31_60", "31–60 days"],
  ["d61_90", "61–90 days"],
  ["d90plus", "Over 90 days"],
];

const RECEIPT_KINDS = [
  ["all", "All documents"],
  ["receipt", "Receipts"],
  ["credit_note", "Credit notes"],
  ["debit_note", "Debit notes"],
  ["refund", "Refunds"],
] as const;

/** Money for the developer and finance: totals, arrears, cashflow, receipts, accounts and the books. */
export function MoneyView() {
  const crm = useCrm();
  const t = useT();
  const [project, setProject] = useState("all");
  const overview = useCrmData<Overview>(
    crm.api("/money", { project: project === "all" ? undefined : project }),
  );
  if (overview.error) return <LoadError message={overview.error} />;
  if (!overview.data) return <Loading />;
  const o = overview.data;
  const monthName = (key: string) =>
    new Intl.DateTimeFormat(undefined, { month: "short", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${key}-01T00:00:00Z`),
    );

  return (
    <div className="space-y-5">
      {crm.me.projects.length > 1 && (
        <Choice
          className="w-full sm:w-56"
          value={project}
          onChange={setProject}
          ariaLabel="Project"
          options={[
            ["all", "All projects"],
            ...crm.me.projects.map((p) => [p.id, p.name] as const),
          ]}
        />
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={t("Sold and booked")} value={money(o.totals.sold)} icon={Banknote} />
        <StatCard label={t("Received")} value={money(o.totals.received)} icon={Wallet} />
        <StatCard label={t("Still owed")} value={money(o.totals.owed)} icon={Banknote} />
        <StatCard label={t("Overdue")} value={money(o.totals.overdue)} icon={AlertTriangle} />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Section title="Arrears by age">
          <ul className="space-y-2 text-sm">
            {AGING.map(([key, label]) => (
              <li key={key}>
                <div className="flex justify-between gap-2">
                  <span>{t(label)}</span>
                  <span className="font-medium">{money(o.aging[key])}</span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-muted">
                  <div
                    className="h-1.5 rounded-full bg-destructive/70"
                    style={{
                      width: `${o.aging.total ? (o.aging[key] / o.aging.total) * 100 : 0}%`,
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </Section>
        <Section title="Cashflow" description="Expected instalments and money received, by month.">
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-1 pr-3 font-medium">{t("Month")}</th>
                  <th className="py-1 pr-3 text-right font-medium">{t("Expected")}</th>
                  <th className="py-1 text-right font-medium">{t("Received")}</th>
                </tr>
              </thead>
              <tbody>
                {o.cashflow.map((row) => (
                  <tr key={row.month} className="border-t border-border">
                    <td className="py-1.5 pr-3">{monthName(row.month)}</td>
                    <td className="whitespace-nowrap py-1.5 pr-3 text-right">
                      {money(row.expected)}
                    </td>
                    <td className="whitespace-nowrap py-1.5 text-right">{money(row.received)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      </div>

      <Section title="Arrears">
        {o.arrears.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            <T>{"Nobody is behind on payments."}</T>
          </p>
        ) : (
          <ul className="divide-y divide-border text-sm">
            {o.arrears.map((a) => (
              <li
                key={a.reservationId}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <Link className="hover:underline" href={crm.href(`/bookings/${a.reservationId}`)}>
                  <span className="font-medium">{a.clientName}</span>
                  <span className="text-muted-foreground">
                    {" "}
                    · {a.unitName} · {a.projectName}
                  </span>
                </Link>
                <span>
                  <span className="font-medium text-destructive">{money(a.overdue)}</span>
                  <span className="text-xs text-muted-foreground">
                    {" "}
                    · {t("since {date}", { date: day(a.oldestDue) })}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Receipts />
      {crm.can("payments_record") && <StatementImport />}
      <Accounts />
      {crm.can("periods_close") && <ClosePeriod books={o.books} onClosed={overview.reload} />}
    </div>
  );
}

function Receipts() {
  const crm = useCrm();
  const t = useT();
  const [from, setFrom] = useState(todayEat(-30));
  const [to, setTo] = useState(todayEat());
  const [kind, setKind] = useState("all");
  const params = { from, to, kind: kind === "all" ? undefined : kind };
  const list = useCrmData<ReceiptListItem[]>(crm.api("/money/receipts", params));
  const columns: DataColumn<ReceiptListItem>[] = [
    {
      key: "number",
      header: t("Number"),
      cell: (r) => (
        <a
          className="font-medium hover:underline"
          href={crm.api(`/bookings/${r.reservationId}/pdf`, { kind: "receipt", ref: r.id })}
          target="_blank"
          rel="noopener"
        >
          {r.number}
        </a>
      ),
      sortValue: (r) => r.number,
    },
    { key: "date", header: t("Date"), cell: (r) => day(r.paidOn), sortValue: (r) => r.paidOn },
    {
      key: "client",
      header: t("Client"),
      cell: (r) => (
        <Link className="hover:underline" href={crm.href(`/bookings/${r.reservationId}`)}>
          {r.clientName}
          <span className="block text-xs text-muted-foreground">{r.unitName}</span>
        </Link>
      ),
    },
    {
      key: "amount",
      header: t("Amount"),
      cell: (r) => money(r.amount),
      sortValue: (r) => r.amount,
      align: "right",
    },
    {
      key: "method",
      header: t("Method"),
      cell: (r) => [t(r.method), r.reference].filter(Boolean).join(" · "),
      hideOnMobile: true,
    },
    { key: "account", header: t("Account"), cell: (r) => r.accountName || "—", hideOnMobile: true },
  ];
  return (
    <Section
      title="Receipts and notes"
      actions={
        <Button asChild size="sm" variant="outline">
          <a href={crm.api("/money/receipts", { ...params, format: "csv" })}>
            <Download className="h-4 w-4" />
            <T>{"Download for Excel"}</T>
          </a>
        </Button>
      }
    >
      <div className="mb-3 flex flex-wrap gap-2">
        <Field label="From" className="w-40">
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="To" className="w-40">
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Field label="Show" className="w-44">
          <Choice value={kind} onChange={setKind} options={RECEIPT_KINDS} />
        </Field>
      </div>
      <DataTable
        rows={list.data ?? []}
        columns={columns}
        getRowId={(r) => r.id}
        loading={list.loading && !list.data}
        error={list.error}
        emptyTitle={t("Nothing in this period")}
      />
    </Section>
  );
}

function StatementImport() {
  const crm = useCrm();
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [lines, setLines] = useState<Match[] | null>(null);
  const [reading, setReading] = useState(false);
  const [done, setDone] = useState<Record<string, boolean>>({});
  const { busy, run } = useAction();

  const read = async (file: File) => {
    setReading(true);
    try {
      const form = new FormData();
      form.set("file", file);
      const res = await fetch(crm.api("/money/statement"), { method: "POST", body: form });
      const json = (await res.json().catch(() => ({}))) as { data?: Match[]; error?: string };
      if (!res.ok || !json.data) throw new Error(json.error || "Could not read the statement");
      setLines(json.data);
      setDone({});
    } catch (error) {
      toast.error(isUserFacingError(error) ? t(error.message) : t("Could not read the statement"));
    } finally {
      setReading(false);
    }
  };

  return (
    <Section
      title="Match a statement"
      description="Upload an M-Pesa or bank statement (Excel or CSV). Each payment in is matched to a booking; you confirm each one."
      actions={
        <Button
          size="sm"
          variant="outline"
          disabled={reading}
          onClick={() => input.current?.click()}
        >
          <FileUp className="h-4 w-4" />
          <T>{reading ? "Reading…" : "Upload statement"}</T>
        </Button>
      }
    >
      <input
        ref={input}
        type="file"
        className="hidden"
        accept=".xlsx,.csv"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void read(file);
        }}
      />
      {lines && (
        <ul className="divide-y divide-border text-sm">
          {lines.map((l) => (
            <li
              key={l.reference}
              className="flex flex-wrap items-center justify-between gap-2 py-2"
            >
              <span className="min-w-0">
                <span className="font-medium">{money(l.amount)}</span> · {l.reference} ·{" "}
                {day(l.paidOnIso)}
                <span className="block text-xs text-muted-foreground">
                  {[l.name, l.phone, l.account].filter(Boolean).join(" · ")}
                  {l.reservationId && ` → ${l.clientName} · ${l.unitName}`}
                </span>
              </span>
              {l.recorded || done[l.reference] ? (
                <span className="text-xs text-success">{t("Recorded")}</span>
              ) : l.reservationId ? (
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await crmSend(crm.api(`/bookings/${l.reservationId}`), {
                        action: "pay",
                        amount: l.amount,
                        paidOn: l.paidOnIso,
                        method: "mpesa",
                        reference: l.reference,
                      });
                      setDone((d) => ({ ...d, [l.reference]: true }));
                    }, "Payment recorded")
                  }
                >
                  <T>{"Record"}</T>
                </Button>
              ) : (
                <span className="text-xs text-muted-foreground">
                  {t("No match: record it from the booking")}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

interface Account {
  id: string;
  kind: "bank" | "mpesa" | "cash";
  name: string;
  number: string;
  bankName: string;
  active: boolean;
}

function Accounts() {
  const crm = useCrm();
  const t = useT();
  const list = useCrmData<Account[]>(crm.api("/money/accounts"));
  const [editing, setEditing] = useState<Account | "new" | null>(null);
  const mayEdit = crm.isDeveloper;
  return (
    <Section
      title="Accounts"
      description="Where buyers pay: bank accounts, M-Pesa paybills and tills, cash."
      actions={
        mayEdit ? (
          <Button size="sm" variant="outline" onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" />
            <T>{"Add account"}</T>
          </Button>
        ) : undefined
      }
    >
      {list.error ? (
        <LoadError message={list.error} />
      ) : !list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          <T>{"No accounts yet."}</T>
        </p>
      ) : (
        <ul className="divide-y divide-border text-sm">
          {list.data.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className={a.active ? "" : "text-muted-foreground line-through"}>
                {a.name}{" "}
                <span className="text-muted-foreground">
                  · {t(a.kind === "mpesa" ? "M-Pesa" : a.kind === "bank" ? "Bank" : "Cash")}{" "}
                  {[a.bankName, a.number].filter(Boolean).join(" ")}
                </span>
              </span>
              {mayEdit && (
                <Button size="sm" variant="ghost" onClick={() => setEditing(a)}>
                  <T>{"Edit"}</T>
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <AccountDialog
          account={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            list.reload();
          }}
        />
      )}
    </Section>
  );
}

function AccountDialog({
  account,
  onClose,
  onSaved,
}: {
  account: Account | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const crm = useCrm();
  const { busy, run } = useAction();
  const [f, setF] = useState({
    kind: account?.kind ?? "mpesa",
    name: account?.name ?? "",
    number: account?.number ?? "",
    bankName: account?.bankName ?? "",
    active: account?.active ?? true,
  });
  return (
    <FormDialog
      open
      title={account ? "Edit account" : "Add account"}
      onClose={onClose}
      busy={busy}
      onSubmit={() =>
        void run(async () => {
          await crmSend(crm.api("/money/accounts"), { id: account?.id, ...f });
          onSaved();
        }, "Account saved")
      }
    >
      <Field label="Kind">
        <Choice
          value={f.kind}
          onChange={(v) => setF({ ...f, kind: v as "bank" })}
          options={[
            ["mpesa", "M-Pesa paybill or till"],
            ["bank", "Bank account"],
            ["cash", "Cash"],
          ]}
        />
      </Field>
      <Field label="Name">
        <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      </Field>
      {f.kind !== "cash" && (
        <Field label={f.kind === "mpesa" ? "Paybill or till number" : "Account number"}>
          <Input value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} />
        </Field>
      )}
      {f.kind === "bank" && (
        <Field label="Bank">
          <Input value={f.bankName} onChange={(e) => setF({ ...f, bankName: e.target.value })} />
        </Field>
      )}
      {account && (
        <Field label="In use">
          <Choice
            value={f.active ? "yes" : "no"}
            onChange={(v) => setF({ ...f, active: v === "yes" })}
            options={[
              ["yes", "Yes"],
              ["no", "No longer used"],
            ]}
          />
        </Field>
      )}
    </FormDialog>
  );
}

function ClosePeriod({ books, onClosed }: { books: Overview["books"]; onClosed: () => void }) {
  const crm = useCrm();
  const t = useT();
  const [through, setThrough] = useState(todayEat(-1));
  const [confirm, setConfirm] = useState(false);
  const { busy, run } = useAction();
  return (
    <Section
      title="Close the books"
      description="Nothing can be added or changed on or before a closed day."
    >
      <p className="mb-3 flex items-center gap-2 text-sm">
        <Lock className="h-4 w-4 text-muted-foreground" />
        {books.closedThrough
          ? t("Closed through {date}", { date: day(books.closedThrough) })
          : t("No period closed yet.")}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Close through" className="w-44">
          <Input type="date" value={through} onChange={(e) => setThrough(e.target.value)} />
        </Field>
        <Button variant="outline" onClick={() => setConfirm(true)}>
          <T>{"Close"}</T>
        </Button>
      </div>
      <FormDialog
        open={confirm}
        destructive
        title="Close the books?"
        description={t(
          "Receipts and notes on or before {date} can no longer be added or changed.",
          { date: day(`${through}T12:00:00Z`) },
        )}
        submitLabel="Close"
        busy={busy}
        onClose={() => setConfirm(false)}
        onSubmit={() =>
          void run(async () => {
            await crmSend(crm.api("/money/close"), { through });
            setConfirm(false);
            onClosed();
          }, "Books closed")
        }
      >
        <span />
      </FormDialog>
    </Section>
  );
}
