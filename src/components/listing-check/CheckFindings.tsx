"use client";

import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n/client";
import { type CheckReason, reasonText } from "@/lib/listing-check/rules";

/** What a submit route returns about the automatic check. */
export interface CheckOutcome {
  passed: boolean;
  reasons: CheckReason[];
}

type Translate = ReturnType<typeof useT>;

/** One toast for the result of sending a listing through the automatic check. */
export function toastCheckOutcome(check: CheckOutcome | undefined, t: Translate, liveText: string) {
  if (!check || check.passed) {
    toast.success(t(liveText));
    return;
  }
  toast.info(t("Under review"), {
    description: t(
      check.reasons.length > 0
        ? "The automatic check found something to fix. A person at Custodian Homes will also look at it."
        : "A person at Custodian Homes is checking it. We will let you know.",
    ),
  });
}

/**
 * Shown on a listing that is under review: a person at Custodian Homes is
 * checking it, and anything the lister can fix themselves.
 */
export function CheckFindings({ reasons }: { reasons: CheckReason[] }) {
  const t = useT();
  return (
    <div className="mt-2 rounded-xl border border-border bg-muted/40 p-3 text-sm">
      <p className="flex items-start gap-2 font-medium text-foreground">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
        <span>{t("A person at Custodian Homes is checking it. We will let you know.")}</span>
      </p>
      {reasons.length > 0 ? (
        <>
          <p className="mt-2 text-muted-foreground">
            {t("Fix these and send it again to publish it sooner:")}
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
            {reasons.map((r) => (
              <li key={`${r.code}:${r.field ?? ""}`} className="break-words">
                {reasonText(r, t)}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

/** Admin view: every finding, including the ones the lister is not told about. */
export function AdminFindings({
  reasons,
  matches,
}: {
  reasons: CheckReason[];
  matches?: { subject: string; id: string; title: string; place: string; why: string }[];
}) {
  const t = useT();
  if (reasons.length === 0) return null;
  const whyLabel: Record<string, string> = {
    name: "same name and place",
    address: "same exact address",
    owner_phone: "same owner phone",
  };
  const subjectLabel: Record<string, string> = {
    sale: "Home for sale",
    broker: "Broker listing",
    property: "Property",
  };
  return (
    <div className="mt-3 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm">
      <p className="font-medium">{t("What the automatic check found")}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        {reasons.map((r) => (
          <li key={`${r.code}:${r.field ?? ""}`} className="break-words">
            {reasonText(r, t)}
          </li>
        ))}
      </ul>
      {matches && matches.length > 0 ? (
        <>
          <p className="mt-2 font-medium">{t("Possible same home")}</p>
          <ul className="mt-1 space-y-0.5">
            {matches.map((m) => (
              <li
                key={`${m.subject}:${m.id}:${m.why}`}
                className="break-words text-muted-foreground"
              >
                {t(subjectLabel[m.subject] ?? m.subject)}: {m.title}
                {m.place ? ` · ${m.place}` : ""} ({t(whyLabel[m.why] ?? m.why)})
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
