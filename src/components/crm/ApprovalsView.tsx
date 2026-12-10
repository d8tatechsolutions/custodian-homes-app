"use client";

import Link from "next/link";
import { useState } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { LoadError } from "@/components/common/LoadError";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/lib/i18n/client";
import { crmSend, useCrm, useCrmData } from "./crm-client";
import { Choice, dayTime, Field, FormDialog, Loading, money, Pill, useAction } from "./crm-ui";

interface Approval {
  id: string;
  kind: string;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  payload: Record<string, unknown>;
  reason: string;
  reservationId: string;
  requestedBy: string;
  mine: boolean;
  projectName: string;
  unitName: string;
  clientName: string;
  decisionNote: string;
  applied: boolean;
  createdAt: string;
  decidedAt: string | null;
}

export const APPROVAL_KIND_LABELS: Record<string, string> = {
  discount: "Discount",
  price_change: "Price change",
  unit_swap: "Unit swap",
  cancellation: "Cancellation",
  schedule_revision: "Revised payment schedule",
  bucket_release: "Release an allocated unit",
  clawback: "Commission clawback",
  commission_payout: "Commission payout",
  credit_note: "Credit note",
  refund: "Refund",
  handover_override: "Keys with open snags",
};

const STATUS_LABELS = {
  pending: "Waiting",
  approved: "Approved",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};

function what(a: Approval, t: ReturnType<typeof useT>): string {
  const p = a.payload;
  const n = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);
  switch (a.kind) {
    case "discount":
      return t("{percent}% off", { percent: n(p.discountPercent) });
    case "price_change": {
      const count = Array.isArray(p.prices) ? p.prices.length : 0;
      return count === 1 ? t("1 unit price") : t("{count} unit prices", { count });
    }
    case "cancellation":
      return t("Refund {amount}", { amount: money(n(p.refundDue)) });
    case "schedule_revision": {
      const count = Array.isArray(p.rows) ? p.rows.length : 0;
      return count === 1 ? t("1 instalment") : t("{count} instalments", { count });
    }
    case "credit_note":
    case "refund":
    case "commission_payout":
    case "clawback":
      return money(n(p.amount));
    default:
      return "";
  }
}

/** Requests waiting for the developer; staff see what they asked for. */
export function ApprovalsView() {
  const crm = useCrm();
  const t = useT();
  const [status, setStatus] = useState<"pending" | "decided">("pending");
  const list = useCrmData<Approval[]>(crm.api("/approvals", { status }));
  const [deciding, setDeciding] = useState<{ item: Approval; approve: boolean } | null>(null);
  const { busy, run } = useAction();
  if (list.error) return <LoadError message={list.error} />;
  return (
    <div className="space-y-4">
      <Choice
        className="w-44"
        value={status}
        onChange={(v) => setStatus(v as "pending")}
        ariaLabel="Status"
        options={[
          ["pending", "Waiting"],
          ["decided", "Decided"],
        ]}
      />
      {!list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <EmptyState title={t(status === "pending" ? "Nothing waiting" : "Nothing decided yet")} />
      ) : (
        <ul className="space-y-3">
          {list.data.map((a) => (
            <li key={a.id} className="rounded-2xl border border-border bg-card p-4 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium">
                    {t(APPROVAL_KIND_LABELS[a.kind] ?? a.kind)}
                    {what(a, t) && <span className="font-normal"> · {what(a, t)}</span>}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {[
                      a.projectName,
                      a.unitName,
                      a.clientName,
                      a.requestedBy || t("System"),
                      dayTime(a.createdAt),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {a.reason && <p className="mt-1">{a.reason}</p>}
                  {a.decisionNote && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t("Decision: {note}", { note: a.decisionNote })}
                    </p>
                  )}
                  {a.reservationId && (
                    <Link
                      className="text-xs text-primary hover:underline"
                      href={crm.href(`/bookings/${a.reservationId}`)}
                    >
                      {t("Open the booking")}
                    </Link>
                  )}
                </div>
                <Pill status={a.status} label={STATUS_LABELS[a.status]} />
              </div>
              {a.status === "pending" && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {crm.isDeveloper && (
                    <>
                      <Button size="sm" onClick={() => setDeciding({ item: a, approve: true })}>
                        <T>{"Approve"}</T>
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setDeciding({ item: a, approve: false })}
                      >
                        <T>{"Reject"}</T>
                      </Button>
                    </>
                  )}
                  {a.mine && !crm.isDeveloper && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await crmSend(crm.api(`/approvals/${a.id}`), { action: "withdraw" });
                          list.reload();
                        }, "Withdrawn")
                      }
                    >
                      <T>{"Withdraw"}</T>
                    </Button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {deciding && (
        <DecideDialog
          item={deciding.item}
          approve={deciding.approve}
          onClose={() => setDeciding(null)}
          onSaved={() => {
            setDeciding(null);
            list.reload();
            crm.reload();
          }}
        />
      )}
    </div>
  );
}

function DecideDialog({
  item,
  approve,
  onClose,
  onSaved,
}: {
  item: Approval;
  approve: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const crm = useCrm();
  const { busy, run } = useAction();
  const [note, setNote] = useState("");
  return (
    <FormDialog
      open
      title={approve ? "Approve" : "Reject"}
      description={approve ? "It is carried out at once." : "The person who asked is told."}
      destructive={!approve}
      submitLabel={approve ? "Approve" : "Reject"}
      onClose={onClose}
      busy={busy}
      onSubmit={() =>
        void run(
          async () => {
            await crmSend(crm.api(`/approvals/${item.id}`), {
              action: approve ? "approve" : "reject",
              note: note || undefined,
            });
            onSaved();
          },
          approve ? "Approved" : "Rejected",
        )
      }
    >
      <Field label="Note (optional)">
        <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </FormDialog>
  );
}
