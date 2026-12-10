"use client";

import { FileDown, KeyRound, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { LoadError } from "@/components/common/LoadError";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { BookingDetail, BookingListItem } from "@/lib/crm/bookings";
import {
  CONVEYANCING_LABELS,
  CONVEYANCING_STAGES,
  DOCUMENT_KINDS,
  DOCUMENT_LABELS,
} from "@/lib/crm/document-rules";
import type { StockView } from "@/lib/crm/stock";
import { PLAN_LABELS, type PlanType } from "@/lib/crm/stock-rules";
import { useT } from "@/lib/i18n/client";
import { BOOKING_STATUS_LABELS } from "./BookingsView";
import { crmSend, todayEat, useCrm, useCrmData } from "./crm-client";
import {
  amountProps,
  Choice,
  day,
  Facts,
  Field,
  FormDialog,
  Loading,
  money,
  Pill,
  Section,
  useAction,
} from "./crm-ui";
import { SalesUpload } from "./SalesUpload";

type Detail = BookingDetail & BookingListItem;

const METHODS = [
  ["mpesa", "M-Pesa"],
  ["bank", "Bank transfer"],
  ["cheque", "Cheque"],
  ["cash", "Cash"],
  ["card", "Card"],
  ["finance", "Bank or SACCO disbursement"],
  ["other", "Other"],
] as const;

const FINANCE_STAGES = [
  ["application", "Application"],
  ["offer_letter", "Offer letter received"],
  ["undertaking", "Undertaking issued"],
  ["disbursing", "Disbursements"],
  ["disbursed", "Fully disbursed"],
] as const;

const APPROVAL_LABELS: Record<string, string> = {
  discount: "Discount",
  price_change: "Price change",
  unit_swap: "Unit swap",
  cancellation: "Cancellation",
  schedule_revision: "Revised schedule",
  bucket_release: "Release allocated unit",
  clawback: "Commission clawback",
  commission_payout: "Commission payout",
  credit_note: "Credit note",
  refund: "Refund",
  handover_override: "Keys with open snags",
};

const RECEIPT_LABELS: Record<string, string> = {
  receipt: "Receipt",
  credit_note: "Credit note",
  debit_note: "Debit note",
  refund: "Refund",
  due: "Due",
};

type Dialog =
  | "pay"
  | "debit"
  | "credit"
  | "refund"
  | "sign"
  | "cancel"
  | "swap"
  | "revise"
  | "demand"
  | "splits"
  | "snag"
  | "keys"
  | "finance"
  | null;

/** One booking: money, papers, approvals, commission and handover. */
export function BookingView({ id }: { id?: string }) {
  const crm = useCrm();
  const t = useT();
  const detail = useCrmData<Detail>(id ? crm.api(`/bookings/${id}`) : null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const { busy, run } = useAction();
  if (detail.error) return <LoadError message={detail.error} />;
  if (!detail.data || !id) return <Loading />;
  const d = detail.data;
  const url = crm.api(`/bookings/${id}`);
  const act = (body: unknown, done: string) =>
    run(async () => {
      const data = await crmSend<Record<string, unknown> | undefined>(url, body);
      detail.reload();
      return data;
    }, done);
  const close = () => setDialog(null);
  const saved = () => {
    setDialog(null);
    detail.reload();
  };
  const pdf = (kind: string, ref?: string) => crm.api(`/bookings/${id}/pdf`, { kind, ref });
  const live = d.status === "confirmed" || d.status === "sold";
  const staffOrDev = crm.me.kind !== "broker";

  const summary: [string, React.ReactNode][] = [
    [
      "Status",
      <Pill key="s" status={d.status} label={BOOKING_STATUS_LABELS[d.status] ?? d.status} />,
    ],
    ["Project", d.projectName ?? "—"],
    [
      "Client",
      d.clientId && staffOrDev ? (
        <Link key="c" className="hover:underline" href={crm.href(`/clients/${d.clientId}`)}>
          {d.clientName}
        </Link>
      ) : (
        d.clientName || "—"
      ),
    ],
    ["Price", money(d.price)],
    ["Payment plan", t(PLAN_LABELS[d.planType as PlanType] ?? d.planType)],
    ["Booked on", day(d.confirmedAt)],
  ];
  if (d.discountPercent)
    summary.push(["Discount", `${d.discountPercent}% (${money(d.listPrice)})`]);
  if (d.agentName) summary.push(["Sales agent", d.agentName]);
  if (d.brokerName) summary.push(["Broker", d.brokerName]);
  summary.push([
    "Sale agreement",
    d.agreementSignedAt
      ? t("Signed {date}", { date: day(d.agreementSignedAt) })
      : d.agreementDueAt
        ? `${t("Due {date}", { date: day(d.agreementDueAt) })}${d.agreementLate ? ` · ${t("Late")}` : ""}`
        : "—",
  ]);
  if (d.keysHandedAt) summary.push(["Keys handed over", day(d.keysHandedAt)]);
  if (d.cancellation) {
    summary.push(["Paid before cancelling", money(d.cancellation.paid)]);
    summary.push(["Kept", money(d.cancellation.kept)]);
    summary.push([
      "Refund due",
      `${money(d.cancellation.refundDue)}${d.cancellation.refundedAt ? ` · ${t("Refunded {date}", { date: day(d.cancellation.refundedAt) })}` : ""}`,
    ]);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl">{d.unitName}</h2>
          <p className="text-sm text-muted-foreground">{d.clientName}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {d.status === "confirmed" && crm.can("documents_manage") && (
            <Button size="sm" className="rounded-full" onClick={() => setDialog("sign")}>
              <T>{"Record the signed agreement"}</T>
            </Button>
          )}
          {d.status === "confirmed" && staffOrDev && crm.can("bookings_make") && (
            <>
              <Button
                size="sm"
                variant="outline"
                className="rounded-full"
                onClick={() => setDialog("swap")}
              >
                <T>{"Swap unit"}</T>
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="rounded-full"
                onClick={() => setDialog("cancel")}
              >
                <T>{"Cancel booking"}</T>
              </Button>
            </>
          )}
        </div>
      </div>

      <Section title="Summary">
        <Facts rows={summary} />
        {staffOrDev && (
          <div className="mt-3 flex flex-wrap gap-2">
            {(["offer_letter", "schedule"] as const).map((kind) => (
              <Button key={kind} asChild size="sm" variant="outline">
                <a href={pdf(kind)} target="_blank" rel="noopener">
                  <FileDown className="h-4 w-4" />
                  {t(kind === "offer_letter" ? "Offer letter" : "Payment schedule")}
                </a>
              </Button>
            ))}
            {d.statement && (
              <Button asChild size="sm" variant="outline">
                <a href={pdf("statement")} target="_blank" rel="noopener">
                  <FileDown className="h-4 w-4" />
                  {t("Statement")}
                </a>
              </Button>
            )}
          </div>
        )}
      </Section>

      {d.statement && (
        <Section
          title="Money"
          description={t("Paid {paid} of {price}. Still owed {owed}; overdue {overdue}.", {
            paid: money(d.statement.paid),
            price: money(d.statement.price),
            owed: money(d.statement.owed),
            overdue: money(d.statement.overdue),
          })}
          actions={
            <>
              {live && crm.can("payments_record") && (
                <Button size="sm" onClick={() => setDialog("pay")}>
                  <Plus className="h-4 w-4" />
                  <T>{"Record payment"}</T>
                </Button>
              )}
              {live && crm.can("notes_issue") && (
                <>
                  <Button size="sm" variant="outline" onClick={() => setDialog("debit")}>
                    <T>{"Debit note"}</T>
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setDialog("credit")}>
                    <T>{"Credit note"}</T>
                  </Button>
                </>
              )}
              {d.status === "cancelled" &&
                d.cancellation &&
                d.cancellation.refundDue > 0 &&
                !d.cancellation.refundedAt &&
                crm.can("payments_record") && (
                  <Button size="sm" variant="outline" onClick={() => setDialog("refund")}>
                    <T>{"Record refund"}</T>
                  </Button>
                )}
              {live && d.statement.overdue > 0 && crm.can("payments_record") && (
                <Button size="sm" variant="outline" onClick={() => setDialog("demand")}>
                  <T>{"Send demand note"}</T>
                </Button>
              )}
            </>
          }
        >
          {/* Phones: one row per line, so every amount shows without sideways scrolling. */}
          <ul className="divide-y divide-border text-sm sm:hidden">
            {d.statement.lines.map((line, i) => (
              <li key={`${line.number}-${i}`} className="py-2">
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0">
                    {t(RECEIPT_LABELS[line.kind] ?? line.kind)}
                    {line.number ? ` ${line.number}` : ""}
                    <span className="block text-xs text-muted-foreground">
                      {day(line.date)}
                      {line.text ? ` · ${t(line.text)}` : ""}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    {line.charge ? <span className="block">{money(line.charge)}</span> : null}
                    {line.payment ? (
                      <span className="block text-success">−{money(line.payment)}</span>
                    ) : null}
                    <span className="block text-xs text-muted-foreground">
                      {t("Balance: {amount}", { amount: money(line.balance) })}
                    </span>
                  </span>
                </div>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full min-w-[36rem] text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-1 pr-3 font-medium">{t("Date")}</th>
                  <th className="py-1 pr-3 font-medium">{t("Details")}</th>
                  <th className="py-1 pr-3 text-right font-medium">{t("Charge")}</th>
                  <th className="py-1 pr-3 text-right font-medium">{t("Paid")}</th>
                  <th className="py-1 text-right font-medium">{t("Balance")}</th>
                </tr>
              </thead>
              <tbody>
                {d.statement.lines.map((line, i) => (
                  <tr key={`${line.number}-${i}`} className="border-t border-border">
                    <td className="py-1.5 pr-3 whitespace-nowrap">{day(line.date)}</td>
                    <td className="py-1.5 pr-3">
                      {t(RECEIPT_LABELS[line.kind] ?? line.kind)}
                      {line.number ? ` ${line.number}` : ""}
                      {line.text ? (
                        <span className="block text-xs text-muted-foreground">{t(line.text)}</span>
                      ) : null}
                    </td>
                    <td className="py-1.5 pr-3 text-right">
                      {line.charge ? money(line.charge) : ""}
                    </td>
                    <td className="py-1.5 pr-3 text-right">
                      {line.payment ? money(line.payment) : ""}
                    </td>
                    <td className="py-1.5 text-right">{money(line.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {d.statement.documents.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {d.statement.documents.map((doc) => (
                <Button key={doc.id} asChild size="sm" variant="ghost">
                  <a href={pdf("receipt", doc.id)} target="_blank" rel="noopener">
                    <FileDown className="h-4 w-4" />
                    {t(RECEIPT_LABELS[doc.kind] ?? doc.kind)} {doc.number}
                  </a>
                </Button>
              ))}
            </div>
          )}
          {d.demandNotes.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm">
              {d.demandNotes.map((n) => (
                <li key={n.number}>
                  <a
                    className="hover:underline"
                    href={pdf("demand_note", n.number)}
                    target="_blank"
                    rel="noopener"
                  >
                    {t("Demand note {number}: {amount} overdue, pay by {date}", {
                      number: n.number,
                      amount: money(n.overdue),
                      date: day(n.payBy),
                    })}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      <Section
        title="Payment schedule"
        actions={
          d.status === "confirmed" &&
          staffOrDev &&
          (crm.can("payments_record") || crm.can("bookings_make")) ? (
            <Button size="sm" variant="outline" onClick={() => setDialog("revise")}>
              <T>{crm.isDeveloper ? "Revise schedule" : "Propose a new schedule"}</T>
            </Button>
          ) : undefined
        }
      >
        <ul className="divide-y divide-border text-sm">
          {d.schedule.map((row) => (
            <li key={row.number} className="flex flex-wrap justify-between gap-2 py-1.5">
              <span>
                {row.label ? t(row.label) : t("Instalment {n}", { n: row.number })}
                <span className="text-muted-foreground"> · {day(row.dueDate)}</span>
              </span>
              <span>
                {row.paidAmount === null
                  ? money(row.amount)
                  : `${money(row.paidAmount)} / ${money(row.amount)}`}
              </span>
            </li>
          ))}
        </ul>
        {d.scheduleRevisions.length > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            {d.scheduleRevisions.length === 1
              ? t("Revised once; the earlier schedule is kept.")
              : t("Revised {count} times; earlier schedules are kept.", {
                  count: d.scheduleRevisions.length,
                })}
          </p>
        )}
      </Section>

      {staffOrDev && (
        <Section
          title="Documents"
          description="The papers this sale needs, uploaded by staff or the buyer."
        >
          <ul className="divide-y divide-border text-sm">
            {d.documents.map((doc, i) => (
              <li
                key={`${doc.kind}-${i}`}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <span className="min-w-0">
                  {t(DOCUMENT_LABELS[doc.kind as keyof typeof DOCUMENT_LABELS] ?? doc.kind)}
                  {doc.required && (
                    <span className="text-xs text-muted-foreground"> · {t("Required")}</span>
                  )}
                  {doc.fileUrl && (
                    <a
                      className="block truncate text-xs text-primary hover:underline"
                      href={doc.fileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {doc.fileName || t("Open")}
                    </a>
                  )}
                </span>
                <span className="flex flex-wrap items-center gap-2">
                  <Pill
                    status={doc.status}
                    label={
                      doc.status === "checked"
                        ? "Checked"
                        : doc.status === "uploaded"
                          ? "Uploaded"
                          : "Missing"
                    }
                  />
                  {crm.can("documents_manage") && doc.status === "uploaded" && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          void act(
                            { action: "document_review", fileUrl: doc.fileUrl, decision: "check" },
                            "Marked as checked",
                          )
                        }
                      >
                        <T>{"Mark checked"}</T>
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() =>
                          void act(
                            { action: "document_review", fileUrl: doc.fileUrl, decision: "remove" },
                            "Removed",
                          )
                        }
                      >
                        <T>{"Remove"}</T>
                      </Button>
                    </>
                  )}
                  {crm.can("documents_manage") && doc.status === "missing" && (
                    <SalesUpload
                      onUploaded={(files) =>
                        void act(
                          {
                            action: "document",
                            kind: doc.kind,
                            fileUrl: files[0].url,
                            fileName: files[0].name,
                          },
                          "Uploaded",
                        )
                      }
                    />
                  )}
                </span>
              </li>
            ))}
          </ul>
          {crm.can("documents_manage") && (
            <OtherDocument onSave={(body) => void act(body, "Uploaded")} />
          )}
        </Section>
      )}

      {staffOrDev && live && (
        <Section title="Conveyancing" description="Where the lawyer's work stands (status only).">
          <div className="flex flex-wrap items-end gap-2">
            {crm.can("documents_manage") ? (
              <Choice
                className="w-full sm:w-64"
                value={d.conveyancing.stage}
                placeholder="Not started"
                onChange={(stage) => void act({ action: "conveyancing", stage }, "Saved")}
                options={CONVEYANCING_STAGES.map((s) => [s, CONVEYANCING_LABELS[s]] as const)}
              />
            ) : (
              <p className="text-sm">
                {d.conveyancing.stage
                  ? t(CONVEYANCING_LABELS[d.conveyancing.stage as keyof typeof CONVEYANCING_LABELS])
                  : t("Not started")}
              </p>
            )}
          </div>
          {d.conveyancing.history.length > 0 && (
            <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
              {d.conveyancing.history.map((h, i) => (
                <li key={i}>
                  {day(h.at)} ·{" "}
                  {t(CONVEYANCING_LABELS[h.stage as keyof typeof CONVEYANCING_LABELS] ?? h.stage)}
                  {h.note ? ` · ${h.note}` : ""}
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      {staffOrDev && d.planType === "bank" && (
        <Section
          title="Mortgage or bank finance"
          actions={
            crm.can("payments_record") || crm.can("documents_manage") ? (
              <Button size="sm" variant="outline" onClick={() => setDialog("finance")}>
                <T>{"Update"}</T>
              </Button>
            ) : undefined
          }
        >
          <Facts
            rows={[
              ["Lender", d.finance.lender || "—"],
              ["Amount", money(d.finance.amount || null)],
              [
                "Step",
                d.finance.stage
                  ? t(FINANCE_STAGES.find(([k]) => k === d.finance.stage)?.[1] ?? d.finance.stage)
                  : "—",
              ],
            ]}
          />
          {d.finance.steps.length > 0 && (
            <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
              {d.finance.steps.map((s, i) => (
                <li key={i}>
                  {day(s.at)} · {t(FINANCE_STAGES.find(([k]) => k === s.stage)?.[1] ?? s.stage)}
                  {s.note ? ` · ${s.note}` : ""}
                  {s.fileUrl && (
                    <a
                      className="ml-1 text-primary hover:underline"
                      href={s.fileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {t("Open")}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      {staffOrDev && d.client && (
        <Section title="Buyer">
          <Facts
            rows={[
              ["Phone", d.client.phone || "—"],
              ["Email", d.client.email || "—"],
              [
                "Identity",
                <Pill
                  key="i"
                  status={d.client.identity}
                  label={
                    d.client.identity === "verified"
                      ? "Verified"
                      : d.client.identity === "pending"
                        ? "Check started"
                        : d.client.identity === "failed"
                          ? "Not verified"
                          : "Not checked"
                  }
                />,
              ],
              ["Buyer's account", d.client.hasAccount ? t("Linked") : t("Not linked yet")],
              ["Buyer code", d.client.claimCode || "—"],
            ]}
          />
          <div className="mt-3 flex flex-wrap gap-2">
            {crm.me.switches.identity &&
              crm.can("documents_manage") &&
              d.client.identity !== "verified" && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={async () => {
                    const data = (await act(
                      { action: "identity_check" },
                      "Identity check started",
                    )) as { url?: string } | undefined;
                    if (data?.url) window.open(data.url, "_blank", "noopener");
                  }}
                >
                  <T>{"Start identity check"}</T>
                </Button>
              )}
            {!d.client.hasAccount && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void act({ action: "claim_code" }, "Buyer code ready")}
              >
                <T>{d.client.claimCode ? "Show buyer code" : "Make a buyer code"}</T>
              </Button>
            )}
          </div>
          {!d.client.hasAccount && (
            <p className="mt-2 text-xs text-muted-foreground">
              <T>
                {
                  "The buyer enters this code on their Purchases page (with the same email or phone) to see this sale in their account."
                }
              </T>
            </p>
          )}
        </Section>
      )}

      {crm.seesMoney && (d.status === "confirmed" || d.status === "sold") && (
        <Section
          title="Commission"
          description="One commission per sale, shared between the agent and the broker."
          actions={
            crm.isDeveloper ? (
              <Button size="sm" variant="outline" onClick={() => setDialog("splits")}>
                <T>{"Set shares"}</T>
              </Button>
            ) : undefined
          }
        >
          {d.splitsMissing && (
            <p className="mb-2 text-sm text-warning">
              <T>{"Set the shares before commission can be earned."}</T>
            </p>
          )}
          {d.splits.length > 0 && (
            <ul className="text-sm">
              {d.splits.map((s) => (
                <li key={s.userId}>
                  {s.name} · {t(s.kind === "broker" ? "Broker" : "Sales agent")} · {s.share}%
                </li>
              ))}
            </ul>
          )}
          {d.commission.length > 0 && (
            <ul className="mt-2 divide-y divide-border text-sm">
              {d.commission.map((c) => (
                <li key={c.id} className="flex justify-between gap-2 py-1">
                  <span>
                    {c.name} · {t(c.type)}
                  </span>
                  <span>{money(c.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      {staffOrDev && d.status === "sold" && (
        <Section
          title="Handover"
          description="Snags are fixed and signed off before the keys are handed over."
          actions={
            crm.can("aftercare_manage") ? (
              <>
                <Button size="sm" variant="outline" onClick={() => setDialog("snag")}>
                  <Plus className="h-4 w-4" />
                  <T>{"Add snag"}</T>
                </Button>
                {!d.keysHandedAt && (
                  <Button size="sm" onClick={() => setDialog("keys")}>
                    <KeyRound className="h-4 w-4" />
                    <T>{"Hand over keys"}</T>
                  </Button>
                )}
              </>
            ) : undefined
          }
        >
          {d.snags.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              <T>{"No snags recorded."}</T>
            </p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {d.snags.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="min-w-0">
                    {s.title}
                    {s.room && <span className="text-muted-foreground"> · {s.room}</span>}
                    {s.details && (
                      <span className="block text-xs text-muted-foreground">{s.details}</span>
                    )}
                  </span>
                  <span className="flex flex-wrap items-center gap-2">
                    <Pill
                      status={
                        s.status === "signed_off" ? "done" : s.status === "fixed" ? "fixed" : "open"
                      }
                      label={
                        s.status === "signed_off"
                          ? "Signed off"
                          : s.status === "fixed"
                            ? "Fixed"
                            : "Open"
                      }
                    />
                    {crm.can("aftercare_manage") && s.status === "open" && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          void act({ action: "snag_fixed", snagId: s.id }, "Marked as fixed")
                        }
                      >
                        <T>{"Mark fixed"}</T>
                      </Button>
                    )}
                    {crm.can("aftercare_manage") &&
                      s.status === "fixed" &&
                      !d.client?.hasAccount && (
                        <SignOffButton
                          onSave={(note) =>
                            void act({ action: "snag_sign_off", snagId: s.id, note }, "Signed off")
                          }
                        />
                      )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {d.keysOverride && (
            <p className="mt-2 text-xs text-muted-foreground">
              {t("Keys handed over with open snags: {reason}", { reason: d.keysOverride })}
            </p>
          )}
        </Section>
      )}

      {d.approvals.length > 0 && (
        <Section title="Approvals">
          <ul className="divide-y divide-border text-sm">
            {d.approvals.map((a) => (
              <li key={a.id} className="flex flex-wrap justify-between gap-2 py-1.5">
                <span>
                  {t(APPROVAL_LABELS[a.kind] ?? a.kind)}
                  {a.reason && (
                    <span className="block text-xs text-muted-foreground">{a.reason}</span>
                  )}
                </span>
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  {day(a.at)}
                  <Pill
                    status={a.status}
                    label={
                      a.status === "pending"
                        ? "Waiting"
                        : a.status === "approved"
                          ? "Approved"
                          : a.status === "rejected"
                            ? "Rejected"
                            : "Withdrawn"
                    }
                  />
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {dialog && (
        <BookingDialogs dialog={dialog} detail={d} url={url} onClose={close} onSaved={saved} />
      )}
    </div>
  );
}

function SignOffButton({ onSave }: { onSave: (note: string) => void }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <T>{"Sign off for the buyer"}</T>
      </Button>
      <FormDialog
        open={open}
        title="Sign off for the buyer"
        description="The buyer has no account, so staff sign off with the buyer present. Say how it was confirmed."
        onClose={() => setOpen(false)}
        onSubmit={() => {
          onSave(note);
          setOpen(false);
        }}
      >
        <Field label="Note">
          <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </FormDialog>
    </>
  );
}

function OtherDocument({ onSave }: { onSave: (body: unknown) => void }) {
  const [kind, setKind] = useState("other");
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
      <Choice
        className="w-full sm:w-64"
        value={kind}
        onChange={setKind}
        ariaLabel="Document"
        options={DOCUMENT_KINDS.map((k) => [k, DOCUMENT_LABELS[k]] as const)}
      />
      <SalesUpload
        label="Upload another"
        onUploaded={(files) =>
          onSave({ action: "document", kind, fileUrl: files[0].url, fileName: files[0].name })
        }
      />
    </div>
  );
}

function BookingDialogs({
  dialog,
  detail: d,
  url,
  onClose,
  onSaved,
}: {
  dialog: Exclude<Dialog, null>;
  detail: Detail;
  url: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const crm = useCrm();
  const t = useT();
  const { busy, run } = useAction();
  const [f, setF] = useState<Record<string, string>>({
    amount: "",
    paidOn: todayEat(),
    method: "mpesa",
    reference: "",
    reason: "",
    dueDate: todayEat(14),
    signedOn: todayEat(),
    payByDays: "7",
    title: "",
    details: "",
    room: "",
    note: "",
    accountId: "none",
    refundDue: d.cancellation ? String(d.cancellation.refundDue) : "",
    lender: d.finance.lender,
    lenderType: d.finance.lenderType || "bank",
    financeAmount: d.finance.amount ? String(d.finance.amount) : "",
    stage: d.finance.stage || "application",
    fileUrl: "",
    toUnitId: "",
  });
  const [photos, setPhotos] = useState<string[]>([]);
  const [rows, setRows] = useState(
    d.schedule.map((r) => ({
      label: r.label,
      dueDate: r.dueDate.slice(0, 10),
      amount: String(r.amount),
    })),
  );
  const [splits, setSplits] = useState(
    d.splits.length
      ? d.splits.map((s) => ({
          userId: s.userId,
          kind: s.kind as "staff" | "broker",
          share: String(s.share),
          name: s.name,
        }))
      : [
          ...(d.agentUserId
            ? [
                {
                  userId: d.agentUserId,
                  kind: "staff" as const,
                  share: "",
                  name: d.agentName ?? "",
                },
              ]
            : []),
          ...(d.brokerUserId
            ? [
                {
                  userId: d.brokerUserId,
                  kind: "broker" as const,
                  share: "",
                  name: d.brokerName ?? "",
                },
              ]
            : []),
        ],
  );
  const accounts = useCrmData<{ id: string; name: string; active: boolean }[]>(
    dialog === "pay" ? crm.api("/money/accounts") : null,
  );
  const stock = useCrmData<StockView>(
    dialog === "swap" ? crm.api(`/projects/${d.developmentId}`) : null,
  );
  const set = (key: string) => (e: { target: { value: string } }) =>
    setF({ ...f, [key]: e.target.value });
  const send = (body: unknown, done: string) =>
    run(async () => {
      await crmSend(url, body);
      onSaved();
    }, done);
  const dev = crm.isDeveloper;

  switch (dialog) {
    case "pay":
      return (
        <FormDialog
          open
          title="Record payment"
          onClose={onClose}
          busy={busy}
          submitLabel="Record payment"
          description="A receipt is made and the oldest instalments are paid first."
          onSubmit={() =>
            void send(
              {
                action: "pay",
                amount: Number(f.amount),
                paidOn: f.paidOn,
                method: f.method,
                reference: f.reference || undefined,
                accountId: f.accountId === "none" ? undefined : f.accountId,
                lender: f.method === "finance" ? f.lender || undefined : undefined,
              },
              "Payment recorded",
            )
          }
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Amount">
              <Input {...amountProps} value={f.amount} onChange={set("amount")} />
            </Field>
            <Field label="Paid on">
              <Input type="date" value={f.paidOn} onChange={set("paidOn")} />
            </Field>
            <Field label="Method">
              <Choice
                value={f.method}
                onChange={(v) => setF({ ...f, method: v })}
                options={METHODS}
              />
            </Field>
            <Field label="Reference" hint="M-Pesa code, bank reference or cheque number">
              <Input value={f.reference} onChange={set("reference")} />
            </Field>
            {(accounts.data ?? []).some((a) => a.active) && (
              <Field label="Paid into" className="sm:col-span-2">
                <Choice
                  value={f.accountId}
                  onChange={(v) => setF({ ...f, accountId: v })}
                  options={[
                    ["none", "Not stated"],
                    ...(accounts.data ?? [])
                      .filter((a) => a.active)
                      .map((a) => [a.id, a.name] as const),
                  ]}
                />
              </Field>
            )}
            {f.method === "finance" && (
              <Field label="Lender" className="sm:col-span-2">
                <Input value={f.lender} onChange={set("lender")} />
              </Field>
            )}
          </div>
        </FormDialog>
      );
    case "debit":
      return (
        <FormDialog
          open
          title="Debit note"
          description="An extra charge on the buyer's account."
          onClose={onClose}
          busy={busy}
          onSubmit={() =>
            void send(
              {
                action: "debit_note",
                amount: Number(f.amount),
                reason: f.reason,
                dueDate: f.dueDate,
              },
              "Debit note added",
            )
          }
        >
          <Field label="Amount">
            <Input {...amountProps} value={f.amount} onChange={set("amount")} />
          </Field>
          <Field label="Due on">
            <Input type="date" value={f.dueDate} onChange={set("dueDate")} />
          </Field>
          <Field label="Reason">
            <Textarea rows={2} value={f.reason} onChange={set("reason")} />
          </Field>
        </FormDialog>
      );
    case "credit":
      return (
        <FormDialog
          open
          title="Credit note"
          description="The developer approves every credit note."
          onClose={onClose}
          busy={busy}
          submitLabel={dev ? "Save" : "Send for approval"}
          onSubmit={() =>
            void send(
              { action: "credit_note", amount: Number(f.amount), reason: f.reason },
              dev ? "Credit note added" : "Sent to the developer for approval",
            )
          }
        >
          <Field label="Amount">
            <Input {...amountProps} value={f.amount} onChange={set("amount")} />
          </Field>
          <Field label="Reason">
            <Textarea rows={2} value={f.reason} onChange={set("reason")} />
          </Field>
        </FormDialog>
      );
    case "refund":
      return (
        <FormDialog
          open
          title="Record refund"
          description="The developer approves the refund before it is recorded."
          onClose={onClose}
          busy={busy}
          submitLabel={dev ? "Save" : "Send for approval"}
          onSubmit={() =>
            void send(
              {
                action: "refund",
                amount: Number(f.amount || f.refundDue),
                paidOn: f.paidOn,
                method: f.method,
                reference: f.reference || undefined,
              },
              dev ? "Refund recorded" : "Sent to the developer for approval",
            )
          }
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Amount">
              <Input {...amountProps} value={f.amount || f.refundDue} onChange={set("amount")} />
            </Field>
            <Field label="Paid on">
              <Input type="date" value={f.paidOn} onChange={set("paidOn")} />
            </Field>
            <Field label="Method">
              <Choice
                value={f.method}
                onChange={(v) => setF({ ...f, method: v })}
                options={METHODS}
              />
            </Field>
            <Field label="Reference">
              <Input value={f.reference} onChange={set("reference")} />
            </Field>
          </div>
        </FormDialog>
      );
    case "sign":
      return (
        <FormDialog
          open
          title="Record the signed agreement"
          description="The unit is sold when the signed sale agreement is recorded."
          onClose={onClose}
          busy={busy}
          onSubmit={() => void send({ action: "sign", signedOn: f.signedOn }, "Marked as sold")}
        >
          <Field label="Signed on">
            <Input type="date" value={f.signedOn} onChange={set("signedOn")} />
          </Field>
        </FormDialog>
      );
    case "cancel":
      return (
        <FormDialog
          open
          destructive
          title="Cancel booking"
          description={
            dev
              ? "The project's cancellation rule sets the refund; you may change it."
              : "The developer approves every cancellation."
          }
          onClose={onClose}
          busy={busy}
          submitLabel={dev ? "Cancel booking" : "Send for approval"}
          onSubmit={() =>
            void send(
              {
                action: "cancel",
                reason: f.reason,
                refundDue: dev && f.refundDue !== "" ? Number(f.refundDue) : undefined,
              },
              dev ? "Booking cancelled" : "Sent to the developer for approval",
            )
          }
        >
          <Field label="Reason">
            <Textarea rows={2} value={f.reason} onChange={set("reason")} />
          </Field>
          {dev && (
            <Field label="Refund (leave empty for the project's rule)">
              <Input {...amountProps} value={f.refundDue} onChange={set("refundDue")} />
            </Field>
          )}
        </FormDialog>
      );
    case "swap": {
      const options = (stock.data?.units ?? []).filter(
        (u) => u.state === "available" && u.unitId !== d.unitId,
      );
      return (
        <FormDialog
          open
          title="Swap unit"
          description="Payments move to the new unit; the price follows the new unit."
          onClose={onClose}
          busy={busy}
          submitLabel={dev ? "Swap" : "Send for approval"}
          onSubmit={() =>
            void send(
              { action: "swap", toUnitId: f.toUnitId, reason: f.reason || undefined },
              dev ? "Unit swapped" : "Sent to the developer for approval",
            )
          }
        >
          {stock.loading && !stock.data ? (
            <Loading />
          ) : (
            <Field label="New unit">
              <Choice
                value={f.toUnitId}
                onChange={(v) => setF({ ...f, toUnitId: v })}
                placeholder="Choose a unit"
                options={options.map(
                  (u) => [u.unitId, `${u.name} · ${u.block} · ${money(u.price)}`] as const,
                )}
              />
            </Field>
          )}
          <Field label={dev ? "Note (optional)" : "Reason"}>
            <Textarea rows={2} value={f.reason} onChange={set("reason")} />
          </Field>
        </FormDialog>
      );
    }
    case "revise": {
      const total = rows.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
      return (
        <FormDialog
          open
          title={dev ? "Revise schedule" : "Propose a new schedule"}
          description={t(
            "Amounts already paid stay. The rows must add up to the price ({price}); now {total}.",
            { price: money(d.price), total: money(total) },
          )}
          onClose={onClose}
          busy={busy}
          submitLabel={dev ? "Save" : "Send for approval"}
          onSubmit={() =>
            void send(
              {
                action: "revise",
                reason: f.reason,
                rows: rows.map((r) => ({
                  label: r.label || undefined,
                  dueDate: r.dueDate,
                  amount: Number(r.amount),
                })),
              },
              dev ? "Schedule revised" : "Sent to the developer for approval",
            )
          }
        >
          <div className="max-h-[40dvh] space-y-2 overflow-y-auto pr-1">
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-[1fr_9rem_7rem_auto] gap-2">
                <Input
                  aria-label={t("Label")}
                  value={r.label}
                  onChange={(e) =>
                    setRows(rows.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))
                  }
                />
                <Input
                  aria-label={t("Due date")}
                  type="date"
                  value={r.dueDate}
                  onChange={(e) =>
                    setRows(rows.map((x, j) => (j === i ? { ...x, dueDate: e.target.value } : x)))
                  }
                />
                <Input
                  aria-label={t("Amount")}
                  {...amountProps}
                  value={r.amount}
                  onChange={(e) =>
                    setRows(rows.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))
                  }
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={rows.length === 1}
                  onClick={() => setRows(rows.filter((_, j) => j !== i))}
                >
                  <T>{"Remove"}</T>
                </Button>
              </div>
            ))}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setRows([...rows, { label: "", dueDate: todayEat(30), amount: "" }])}
          >
            <T>{"Add a row"}</T>
          </Button>
          <Field label="Reason">
            <Textarea rows={2} value={f.reason} onChange={set("reason")} />
          </Field>
        </FormDialog>
      );
    }
    case "demand":
      return (
        <FormDialog
          open
          title="Send demand note"
          description="A numbered PDF is sent to the buyer and kept here."
          onClose={onClose}
          busy={busy}
          submitLabel="Send"
          onSubmit={() =>
            void send({ action: "demand_note", payByDays: Number(f.payByDays) }, "Demand note sent")
          }
        >
          <Field label="Days to pay">
            <Input type="number" min={1} max={60} value={f.payByDays} onChange={set("payByDays")} />
          </Field>
        </FormDialog>
      );
    case "splits": {
      const total = splits.reduce((sum, s) => sum + (Number(s.share) || 0), 0);
      const candidates = crm.me.team.filter(
        (m) => m.title === "sales" && !splits.some((s) => s.userId === m.id),
      );
      return (
        <FormDialog
          open
          title="Commission shares"
          description={t("Shares add up to 100%. Now: {total}%", { total })}
          onClose={onClose}
          busy={busy}
          onSubmit={() =>
            void send(
              {
                action: "splits",
                splits: splits.map((s) => ({
                  userId: s.userId,
                  kind: s.kind,
                  share: Number(s.share) || 0,
                })),
              },
              "Shares saved",
            )
          }
        >
          {splits.map((s, i) => (
            <div key={s.userId} className="grid grid-cols-[1fr_6rem_auto] items-center gap-2">
              <span className="truncate text-sm">
                {s.name || "—"} · {t(s.kind === "broker" ? "Broker" : "Sales agent")}
              </span>
              <Input
                aria-label={t("Share %")}
                {...amountProps}
                value={s.share}
                onChange={(e) =>
                  setSplits(splits.map((x, j) => (j === i ? { ...x, share: e.target.value } : x)))
                }
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setSplits(splits.filter((_, j) => j !== i))}
              >
                <T>{"Remove"}</T>
              </Button>
            </div>
          ))}
          {candidates.length > 0 && (
            <Choice
              value=""
              placeholder="Add a sales agent"
              onChange={(v) => {
                const m = crm.me.team.find((x) => x.id === v);
                if (m)
                  setSplits([...splits, { userId: m.id, kind: "staff", share: "", name: m.name }]);
              }}
              options={candidates.map((m) => [m.id, m.name] as const)}
            />
          )}
        </FormDialog>
      );
    }
    case "snag":
      return (
        <FormDialog
          open
          title="Add snag"
          onClose={onClose}
          busy={busy}
          onSubmit={() =>
            void send(
              {
                action: "snag",
                title: f.title,
                details: f.details || undefined,
                room: f.room || undefined,
                photos,
              },
              "Snag added",
            )
          }
        >
          <Field label="What needs fixing">
            <Input value={f.title} onChange={set("title")} />
          </Field>
          <Field label="Room (optional)">
            <Input value={f.room} onChange={set("room")} />
          </Field>
          <Field label="Details (optional)">
            <Textarea rows={2} value={f.details} onChange={set("details")} />
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <SalesUpload
              label="Add photos"
              accept="image/*"
              multiple
              onUploaded={(files) => setPhotos([...photos, ...files.map((x) => x.url)].slice(0, 8))}
            />
            {photos.length > 0 && (
              <span className="text-xs text-muted-foreground">
                {photos.length === 1 ? t("1 photo") : t("{count} photos", { count: photos.length })}
              </span>
            )}
          </div>
        </FormDialog>
      );
    case "keys": {
      const open = d.snags.filter((s) => s.status !== "signed_off").length;
      return (
        <FormDialog
          open
          title="Hand over keys"
          description={
            open === 1
              ? t(
                  "1 snag is not signed off. Give a reason to hand over anyway (the developer approves).",
                )
              : open > 0
                ? t(
                    "{count} snags are not signed off. Give a reason to hand over anyway (the developer approves).",
                    { count: open },
                  )
                : "All snags are signed off."
          }
          onClose={onClose}
          busy={busy}
          submitLabel="Hand over keys"
          onSubmit={() =>
            void send(
              { action: "keys", overrideReason: open > 0 ? f.reason : undefined },
              open > 0 && !dev ? "Sent to the developer for approval" : "Keys handed over",
            )
          }
        >
          {open > 0 && (
            <Field label="Reason">
              <Textarea rows={2} value={f.reason} onChange={set("reason")} />
            </Field>
          )}
        </FormDialog>
      );
    }
    case "finance":
      return (
        <FormDialog
          open
          title="Mortgage or bank finance"
          onClose={onClose}
          busy={busy}
          onSubmit={() =>
            void send(
              {
                action: "finance",
                lender: f.lender || undefined,
                lenderType: f.lenderType as "bank",
                amount: f.financeAmount ? Number(f.financeAmount) : undefined,
                stage: f.stage,
                note: f.note || undefined,
                fileUrl: f.fileUrl || undefined,
              },
              "Saved",
            )
          }
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Lender">
              <Input value={f.lender} onChange={set("lender")} />
            </Field>
            <Field label="Type">
              <Choice
                value={f.lenderType}
                onChange={(v) => setF({ ...f, lenderType: v })}
                options={[
                  ["bank", "Bank"],
                  ["sacco", "SACCO"],
                  ["other", "Other"],
                ]}
              />
            </Field>
            <Field label="Amount">
              <Input {...amountProps} value={f.financeAmount} onChange={set("financeAmount")} />
            </Field>
            <Field label="Step">
              <Choice
                value={f.stage}
                onChange={(v) => setF({ ...f, stage: v })}
                options={FINANCE_STAGES}
              />
            </Field>
          </div>
          <Field label="Note (optional)">
            <Textarea rows={2} value={f.note} onChange={set("note")} />
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <SalesUpload
              label="Attach the letter"
              onUploaded={(files) => setF({ ...f, fileUrl: files[0].url })}
            />
            {f.fileUrl && <span className="text-xs text-success">{t("Attached")}</span>}
          </div>
          <p className="text-xs text-muted-foreground">
            <T>
              {
                "Disbursements are recorded as payments with the method “Bank or SACCO disbursement”."
              }
            </T>
          </p>
        </FormDialog>
      );
    default:
      return null;
  }
}
