"use client";

import { Loader2, Plus, Trash2, Upload } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { useAuth } from "@/hooks/use-auth";
import { formatMoney, inCurrency } from "@/lib/currency";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import { useUploadThing } from "@/lib/uploadthing";

export interface DepositView {
  id: string;
  amount: number;
  /** Missing = KES. */
  currency?: string;
  paidAmount: number;
  status: "billed" | "held" | "proposed" | "disputed" | "settled";
  deductions: { kind: string; amount: number; description: string; photos: string[] }[];
  disputeUntil: string | null;
  disputeReason: string;
  debtCovered: number;
  refundedAmount: number;
  paidAt: string | null;
  settledAt: string | null;
}

export const DEPOSIT_STATUS_WORD: Record<DepositView["status"], string> = {
  billed: "Billed, not paid yet",
  held: "Held",
  proposed: "Deductions proposed",
  disputed: "Deductions disputed",
  settled: "Settled",
};

export const DEDUCTION_WORD: Record<string, string> = {
  damage: "Damage",
  unpaid_rent: "Unpaid rent and charges",
  cleaning: "Cleaning",
  other: "Other",
};

interface Draft {
  kind: "damage" | "cleaning" | "other";
  amount: string;
  description: string;
  photos: string[];
}

async function post(url: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || "Something went wrong");
  return json;
}

/**
 * A tenant's deposit (decisions DEP-1..DEP-3): record one paid outside the
 * platform, list deductions at move-out (damage needs photos; unpaid rent is
 * added by itself), and settle once the tenant had their 7 days.
 */
export function TenantDepositDialog({
  tenant,
  onClose,
}: {
  tenant: { _id: string; name: string };
  onClose: () => void;
}) {
  const t = useT();
  const { user } = useAuth();
  const ownerSide = user?.role === "admin" || user?.role === "system-admin";
  const [rows, setRows] = useState<DepositView[] | null>(null);
  // What a deposit recorded now is in (the property's currency).
  const [newCurrency, setNewCurrency] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState({ amount: "", paidOn: "" });
  const [editing, setEditing] = useState<string>("");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [settle, setSettle] = useState({ method: "M-Pesa", reference: "" });
  const uploadFor = useRef<number>(-1);
  const fileRef = useRef<HTMLInputElement>(null);
  const { startUpload, isUploading } = useUploadThing("depositEvidence", {
    onClientUploadComplete: (res) => {
      const index = uploadFor.current;
      setDrafts((current) =>
        current.map((d, i) =>
          i === index ? { ...d, photos: [...d.photos, ...res.map((f) => f.ufsUrl)] } : d,
        ),
      );
    },
    onUploadError: (error) => {
      toast.error(t("Upload failed"), {
        description: isUserFacingError(error) ? t(error.message) : undefined,
      });
    },
  });

  const url = `/api/v1/tenants/${tenant._id}/deposits`;
  const load = useCallback(async () => {
    const res = await fetch(url, { cache: "no-store" });
    const json = await res.json().catch(() => ({}));
    setRows(res.ok && Array.isArray(json.data) ? json.data : []);
    setNewCurrency(typeof json.currency === "string" ? json.currency : undefined);
  }, [url]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (body: unknown, done: string) => {
    setBusy(true);
    try {
      await post(url, body);
      toast.success(t(done));
      await load();
      return true;
    } catch (err) {
      toast.error(t("Could not update the deposit"), {
        description: isUserFacingError(err) ? t(err.message) : undefined,
      });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const startEditing = (deposit: DepositView) => {
    setEditing(deposit.id);
    setDrafts(
      deposit.deductions
        .filter((d) => d.kind !== "unpaid_rent")
        .map((d) => ({
          kind: d.kind as Draft["kind"],
          amount: String(d.amount),
          description: d.description,
          photos: d.photos,
        })),
    );
  };

  const draftsValid = drafts.every(
    (d) =>
      Number(d.amount) > 0 &&
      d.description.trim().length >= 2 &&
      (d.kind !== "damage" || d.photos.length > 0),
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            <T>{"Deposit"}</T>
          </DialogTitle>
          <DialogDescription>{tenant.name}</DialogDescription>
        </DialogHeader>

        {!rows ? (
          <p className="text-sm text-muted-foreground">
            <T>{"Loading…"}</T>
          </p>
        ) : (
          <div className="space-y-4">
            {rows.length === 0 && (
              <p className="text-sm text-muted-foreground">
                <T>{"No deposit recorded for this tenant."}</T>
              </p>
            )}
            {rows.map((d) => {
              const canPropose = ownerSide && ["held", "proposed", "disputed"].includes(d.status);
              const disputeOpen =
                d.status === "proposed" && d.disputeUntil && new Date(d.disputeUntil) > new Date();
              const canSettle =
                ownerSide && ["held", "proposed", "disputed"].includes(d.status) && !disputeOpen;
              return (
                <div key={d.id} className="space-y-3 rounded-xl border border-border p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium tabular-nums">
                      {formatMoney(d.paidAmount, d.currency)} / {formatMoney(d.amount, d.currency)}
                    </span>
                    <Badge variant="outline" className="rounded-full">
                      <T>{DEPOSIT_STATUS_WORD[d.status]}</T>
                    </Badge>
                  </div>
                  {d.deductions.length > 0 && (
                    <ul className="space-y-1">
                      {d.deductions.map((x, i) => (
                        <li key={`${x.kind}-${i}`} className="flex justify-between gap-2">
                          <span>
                            <T>{DEDUCTION_WORD[x.kind] ?? x.kind}</T>: {x.description}
                            {x.photos.length > 0 && (
                              <span className="ml-1 text-xs text-muted-foreground">
                                {x.photos.length === 1
                                  ? t("1 photo")
                                  : t("{count} photos", { count: String(x.photos.length) })}
                              </span>
                            )}
                          </span>
                          <span className="tabular-nums">{formatMoney(x.amount, d.currency)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {d.disputeUntil && d.status === "proposed" ? (
                    <p className="text-xs text-muted-foreground">
                      {t("The tenant can dispute until {date}.", {
                        date: formatDate(d.disputeUntil),
                      })}
                    </p>
                  ) : null}
                  {d.status === "disputed" && d.disputeReason ? (
                    <p className="rounded-lg bg-warning/10 p-2 text-xs">{d.disputeReason}</p>
                  ) : null}
                  {d.status === "settled" ? (
                    <p className="text-xs text-muted-foreground">
                      {t("Unpaid rent covered {debt}. Refunded {refund}.", {
                        debt: formatMoney(d.debtCovered, d.currency),
                        refund: formatMoney(d.refundedAmount, d.currency),
                      })}
                    </p>
                  ) : null}

                  {editing === d.id ? (
                    <div className="space-y-2 rounded-lg bg-muted/40 p-2">
                      <p className="text-xs text-muted-foreground">
                        <T>
                          {
                            "Unpaid rent is added by itself from what the tenant owes. Damage needs at least one photo."
                          }
                        </T>
                      </p>
                      {drafts.map((x, i) => (
                        <div
                          key={`draft-${i}`}
                          className="grid gap-2 sm:grid-cols-[8rem_7rem_1fr_auto]"
                        >
                          <Select
                            value={x.kind}
                            onValueChange={(v) =>
                              setDrafts(
                                drafts.map((y, j) =>
                                  j === i ? { ...y, kind: v as Draft["kind"] } : y,
                                ),
                              )
                            }
                          >
                            <SelectTrigger aria-label={t("Kind")}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {(["damage", "cleaning", "other"] as const).map((k) => (
                                <SelectItem key={k} value={k}>
                                  {t(DEDUCTION_WORD[k])}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Input
                            aria-label={inCurrency(t("Amount (KES)"), d.currency)}
                            type="number"
                            inputMode="decimal"
                            min={0}
                            value={x.amount}
                            onChange={(e) =>
                              setDrafts(
                                drafts.map((y, j) =>
                                  j === i ? { ...y, amount: e.target.value } : y,
                                ),
                              )
                            }
                          />
                          <Input
                            aria-label={t("What for")}
                            placeholder={t("What for")}
                            maxLength={500}
                            value={x.description}
                            onChange={(e) =>
                              setDrafts(
                                drafts.map((y, j) =>
                                  j === i ? { ...y, description: e.target.value } : y,
                                ),
                              )
                            }
                          />
                          <div className="flex gap-1">
                            <Button
                              type="button"
                              size="icon"
                              variant="outline"
                              aria-label={t("Add photos")}
                              disabled={isUploading}
                              onClick={() => {
                                uploadFor.current = i;
                                fileRef.current?.click();
                              }}
                            >
                              {isUploading && uploadFor.current === i ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Upload className="h-4 w-4" />
                              )}
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              aria-label={t("Remove")}
                              onClick={() => setDrafts(drafts.filter((_, j) => j !== i))}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                          {x.photos.length > 0 && (
                            <p className="text-xs text-muted-foreground sm:col-span-4">
                              {x.photos.length === 1
                                ? t("1 photo")
                                : t("{count} photos", { count: String(x.photos.length) })}
                            </p>
                          )}
                        </div>
                      ))}
                      <input
                        ref={fileRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/heic"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          const files = Array.from(e.target.files ?? []);
                          if (files.length) void startUpload(files);
                          e.target.value = "";
                        }}
                      />
                      <div className="flex flex-wrap justify-between gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          className="rounded-full"
                          onClick={() =>
                            setDrafts([
                              ...drafts,
                              { kind: "damage", amount: "", description: "", photos: [] },
                            ])
                          }
                        >
                          <Plus className="mr-1 h-4 w-4" />
                          <T>{"Add a deduction"}</T>
                        </Button>
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            className="rounded-full"
                            onClick={() => setEditing("")}
                          >
                            <T>{"Back"}</T>
                          </Button>
                          <Button
                            size="sm"
                            className="rounded-full"
                            disabled={busy || isUploading || !draftsValid}
                            onClick={() =>
                              void run(
                                {
                                  action: "propose",
                                  depositId: d.id,
                                  deductions: drafts.map((x) => ({
                                    kind: x.kind,
                                    amount: Number(x.amount),
                                    description: x.description.trim(),
                                    photos: x.photos,
                                  })),
                                },
                                "Sent to the tenant. They have 7 days to dispute.",
                              ).then((ok) => ok && setEditing(""))
                            }
                          >
                            <T>{"Send to the tenant"}</T>
                          </Button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap justify-end gap-2">
                      {canPropose && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="rounded-full"
                          onClick={() => startEditing(d)}
                        >
                          <T>{d.deductions.length ? "Change deductions" : "List deductions"}</T>
                        </Button>
                      )}
                    </div>
                  )}

                  {canSettle && editing !== d.id && (
                    <div className="grid gap-2 rounded-lg border border-border p-2 sm:grid-cols-[8rem_1fr_auto]">
                      <Select
                        value={settle.method}
                        onValueChange={(v) => setSettle({ ...settle, method: v })}
                      >
                        <SelectTrigger aria-label={t("How the rest is refunded")}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {["M-Pesa", "Bank", "Cash", "Cheque", "Other"].map((m) => (
                            <SelectItem key={m} value={m}>
                              {t(m)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Input
                        aria-label={t("Refund reference")}
                        placeholder={t("Refund reference")}
                        maxLength={100}
                        value={settle.reference}
                        onChange={(e) => setSettle({ ...settle, reference: e.target.value })}
                      />
                      <Button
                        size="sm"
                        className="rounded-full"
                        disabled={busy}
                        onClick={() =>
                          void run(
                            {
                              action: "settle",
                              depositId: d.id,
                              refundMethod: settle.method,
                              refundReference: settle.reference.trim(),
                            },
                            "Deposit settled",
                          )
                        }
                      >
                        <T>{"Settle deposit"}</T>
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}

            {ownerSide && (
              <div className="space-y-2 rounded-xl border border-dashed border-border p-3">
                <h3 className="text-sm font-medium">
                  <T>{"Record a deposit paid outside the platform"}</T>
                </h3>
                <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                  <div className="space-y-1">
                    <Label htmlFor="dep-amount">{inCurrency(t("Amount (KES)"), newCurrency)}</Label>
                    <Input
                      id="dep-amount"
                      type="number"
                      inputMode="decimal"
                      min={0}
                      value={recording.amount}
                      onChange={(e) => setRecording({ ...recording, amount: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dep-date">{t("Paid on")}</Label>
                    <Input
                      id="dep-date"
                      type="date"
                      max={new Date().toISOString().slice(0, 10)}
                      value={recording.paidOn}
                      onChange={(e) => setRecording({ ...recording, paidOn: e.target.value })}
                    />
                  </div>
                  <Button
                    className="self-end rounded-full"
                    disabled={busy || !(Number(recording.amount) > 0) || !recording.paidOn}
                    onClick={() =>
                      void run(
                        {
                          action: "record",
                          amount: Number(recording.amount),
                          paidOn: recording.paidOn,
                        },
                        "Deposit recorded",
                      ).then((ok) => ok && setRecording({ amount: "", paidOn: "" }))
                    }
                  >
                    <T>{"Record"}</T>
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
