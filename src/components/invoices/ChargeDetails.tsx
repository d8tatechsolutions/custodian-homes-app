"use client";

import { useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import type { Invoice } from "@/types/invoicing";

/**
 * A repair charge (client decision TSK-2): why the tenant pays and the photos.
 * The tenant may dispute it for 7 days after it is issued; the owner or
 * property manager then keeps or drops it. Nothing renders for other invoices.
 */
export function ChargeDetails({
  invoice,
  side,
  onChanged,
}: {
  invoice: Invoice;
  /** "tenant" may dispute; "owner" (owner or property manager) decides. */
  side: "tenant" | "owner" | "staff";
  onChanged?: () => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const charge = invoice.charge;
  if (invoice.kind !== "charge" || !charge) return null;

  const until = charge.disputeUntil ? new Date(charge.disputeUntil) : null;
  const unpaid = invoice.status !== "paid" && invoice.status !== "void";
  const canDispute =
    side === "tenant" && unpaid && !charge.dispute && until !== null && until > new Date();

  const post = async (url: string, body: unknown, done: string) => {
    setBusy(true);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not save");
      toast.success(t(done));
      setOpen(false);
      setText("");
      onChanged?.();
    } catch (err) {
      toast.error(t("Could not save"), {
        description: isUserFacingError(err) ? t(err.message) : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2 space-y-2 rounded-lg bg-muted/40 p-2 text-xs font-normal">
      <p>
        <span className="text-muted-foreground">
          <T>{"Why:"}</T>
        </span>{" "}
        {charge.reason}
      </p>
      {charge.photos.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {charge.photos.map((photo, i) => (
            <a
              key={photo}
              href={photo}
              target="_blank"
              rel="noreferrer noopener"
              className="text-primary underline"
            >
              {t("Photo {n}", { n: String(i + 1) })}
            </a>
          ))}
        </div>
      )}
      {charge.dispute ? (
        <p className="text-muted-foreground">
          <T>
            {charge.dispute.status === "open"
              ? "Disputed: waiting for the owner or manager."
              : charge.dispute.status === "upheld"
                ? "Dispute accepted: the charge was cancelled."
                : "Dispute looked at: the charge stays."}
          </T>{" "}
          {charge.dispute.reason}
        </p>
      ) : canDispute && until ? (
        <p className="text-muted-foreground">
          {t("You can dispute this charge until {date}.", { date: formatDate(until) })}
        </p>
      ) : null}

      {canDispute &&
        (open ? (
          <div className="space-y-2">
            <Textarea
              rows={2}
              maxLength={1000}
              value={text}
              placeholder={t("What do you disagree with?")}
              onChange={(e) => setText(e.target.value)}
            />
            <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
              <Button
                size="sm"
                variant="outline"
                className="rounded-full"
                onClick={() => setOpen(false)}
              >
                <T>{"Back"}</T>
              </Button>
              <Button
                size="sm"
                className="rounded-full"
                disabled={busy || text.trim().length < 5}
                onClick={() =>
                  void post(
                    `/api/v1/tenant/me/invoices/${invoice._id}/dispute`,
                    { reason: text.trim() },
                    "Dispute sent. The owner or manager will decide.",
                  )
                }
              >
                <T>{"Send dispute"}</T>
              </Button>
            </div>
          </div>
        ) : (
          <Button
            size="sm"
            variant="outline"
            className="rounded-full"
            onClick={() => setOpen(true)}
          >
            <T>{"Dispute this charge"}</T>
          </Button>
        ))}

      {side === "owner" && charge.dispute?.status === "open" && (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            className="rounded-full"
            disabled={busy}
            onClick={() =>
              void post(
                `/api/v1/invoices/${invoice._id}/charge-dispute`,
                { decision: "keep" },
                "The charge stays. The tenant has been told.",
              )
            }
          >
            <T>{"Keep the charge"}</T>
          </Button>
          <Button
            size="sm"
            className="rounded-full"
            disabled={busy}
            onClick={() =>
              void post(
                `/api/v1/invoices/${invoice._id}/charge-dispute`,
                { decision: "drop" },
                "Charge cancelled. The tenant has been told.",
              )
            }
          >
            <T>{"Cancel the charge"}</T>
          </Button>
        </div>
      )}
    </div>
  );
}
