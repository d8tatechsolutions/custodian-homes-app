"use client";

import { Briefcase, Check, FileText, Plus, UserPlus, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { HandoverOffers } from "@/components/developments/HandoverOffers";
import { T } from "@/components/i18n/T";
import { AllStatements } from "@/components/management/AllStatements";
import { StatementDialog } from "@/components/management/StatementDialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { useProperties } from "@/hooks/use-properties";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

export interface Appointment {
  id: string;
  propertyId: string;
  propertyTitle: string;
  ownerId: string;
  ownerName: string;
  managerUserId: string;
  managerName: string;
  status: "pending" | "active" | "declined" | "cancelled" | "ended";
  feePercent: number;
  rentTo: "owner" | "manager";
  note: string;
  createdAt: string | null;
  respondedAt: string | null;
  endedAt: string | null;
}

const STATUS_WORD: Record<Appointment["status"], string> = {
  pending: "Waiting for an answer",
  active: "Managing",
  declined: "Declined",
  cancelled: "Withdrawn",
  ended: "Ended",
};

const STATUS_CLASS: Record<Appointment["status"], string> = {
  pending: "bg-warning/15 text-warning",
  active: "bg-success/15 text-success",
  declined: "bg-muted text-muted-foreground",
  cancelled: "bg-muted text-muted-foreground",
  ended: "bg-muted text-muted-foreground",
};

async function postJson(url: string, body: unknown) {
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
 * Property managers (decision 2026-12-03). Owners appoint a manager per
 * property and see monthly statements; managers answer requests, see the
 * statements of the properties they run and record money sent on.
 */
export function ManagementPanel() {
  const t = useT();
  const { user } = useAuth();
  const isManager = user?.accountType === "manager";
  const [data, setData] = useState<{ asOwner: Appointment[]; asManager: Appointment[] }>({
    asOwner: [],
    asManager: [],
  });
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [appointOpen, setAppointOpen] = useState(false);
  const [ending, setEnding] = useState<Appointment | null>(null);
  const [statementFor, setStatementFor] = useState<{
    appointment: Appointment;
    side: "owner" | "manager";
  } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/manager-appointments?all=1", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.data) setData(json.data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (appointment: Appointment, action: string, reason?: string) => {
    setBusyId(appointment.id);
    try {
      await postJson(`/api/v1/manager-appointments/${appointment.id}`, { action, reason });
      const done: Record<string, string> = {
        accept: "You now manage this property",
        decline: "Request declined",
        cancel: "Request withdrawn",
        end: "Management ended",
      };
      toast.success(t(done[action] ?? "Saved"));
      await load();
    } catch (err) {
      toast.error(t("Could not update the appointment"), {
        description: isUserFacingError(err) ? t(err.message) : undefined,
      });
    } finally {
      setBusyId("");
    }
  };

  const ownerRows = data.asOwner;
  const managerRows = data.asManager;

  return (
    <div className="space-y-10">
      <HandoverOffers />
      <section aria-labelledby="your-managers">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="your-managers" className="font-display text-xl font-semibold">
              <T>{"Managers of your properties"}</T>
            </h2>
            <p className="text-sm text-muted-foreground">
              <T>
                {
                  "Appoint a property manager to run a property for you. They accept first; you can end it at any time."
                }
              </T>
            </p>
          </div>
          <Button className="rounded-full" onClick={() => setAppointOpen(true)}>
            <UserPlus className="mr-1 h-4 w-4" />
            <T>{"Appoint a manager"}</T>
          </Button>
        </div>
        <AppointmentList
          rows={ownerRows}
          loading={loading}
          empty="No managers yet."
          side="owner"
          busyId={busyId}
          onCancel={(a) => void act(a, "cancel")}
          onEnd={setEnding}
          onStatement={(a) => setStatementFor({ appointment: a, side: "owner" })}
        />
      </section>

      {(isManager || managerRows.length > 0) && (
        <section aria-labelledby="you-manage">
          <div className="mb-4">
            <h2 id="you-manage" className="font-display text-xl font-semibold">
              <T>{"Properties you manage"}</T>
            </h2>
            <p className="text-sm text-muted-foreground">
              <T>
                {
                  "Owners' requests to you, and the properties you run for them. Accepted properties appear in your Portfolio."
                }
              </T>
            </p>
          </div>
          <AppointmentList
            rows={managerRows}
            loading={loading}
            empty="No owner has asked you to manage a property yet."
            side="manager"
            busyId={busyId}
            onAccept={(a) => void act(a, "accept")}
            onDecline={(a) => void act(a, "decline")}
            onStatement={(a) => setStatementFor({ appointment: a, side: "manager" })}
          />
        </section>
      )}

      {managerRows.some((a) => a.status === "active" || a.status === "ended") && <AllStatements />}

      {appointOpen && (
        <AppointDialog
          open={appointOpen}
          onOpenChange={setAppointOpen}
          ownerId={user?.id ?? ""}
          onDone={() => {
            setAppointOpen(false);
            void load();
          }}
        />
      )}

      <EndDialog
        appointment={ending}
        onClose={() => setEnding(null)}
        onConfirm={(reason) => {
          if (ending) void act(ending, "end", reason);
          setEnding(null);
        }}
      />

      {statementFor && (
        <StatementDialog
          appointment={statementFor.appointment}
          side={statementFor.side}
          onClose={() => setStatementFor(null)}
        />
      )}
    </div>
  );
}

function AppointmentList({
  rows,
  loading,
  empty,
  side,
  busyId,
  onAccept,
  onDecline,
  onCancel,
  onEnd,
  onStatement,
}: {
  rows: Appointment[];
  loading: boolean;
  empty: string;
  side: "owner" | "manager";
  busyId: string;
  onAccept?: (a: Appointment) => void;
  onDecline?: (a: Appointment) => void;
  onCancel?: (a: Appointment) => void;
  onEnd?: (a: Appointment) => void;
  onStatement: (a: Appointment) => void;
}) {
  const t = useT();
  if (loading) {
    return (
      <p className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
        <T>{"Loading…"}</T>
      </p>
    );
  }
  if (rows.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card/50 p-8 text-center">
        <Briefcase className="mx-auto h-7 w-7 text-muted-foreground" />
        <p className="mt-2 text-sm text-muted-foreground">
          <T>{empty}</T>
        </p>
      </div>
    );
  }
  return (
    <ul className="space-y-3">
      {rows.map((a) => (
        <li
          key={a.id}
          className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0">
            <p className="truncate font-medium">{a.propertyTitle || t("A property")}</p>
            <p className="text-sm text-muted-foreground">
              {side === "owner"
                ? t("Manager: {name}", { name: a.managerName || "—" })
                : t("Owner: {name}", { name: a.ownerName || "—" })}
              {" · "}
              {t("Fee {fee}% of rent collected", { fee: String(a.feePercent) })}
              {" · "}
              {a.rentTo === "manager" ? t("Rent paid to the manager") : t("Rent paid to the owner")}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <Badge className={`${STATUS_CLASS[a.status]} hover:opacity-100`}>
                <T>{STATUS_WORD[a.status]}</T>
              </Badge>
              {a.createdAt ? (
                <span>{t("Sent {date}", { date: formatDate(a.createdAt) })}</span>
              ) : null}
              {a.endedAt ? <span>{t("Ended {date}", { date: formatDate(a.endedAt) })}</span> : null}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
            {side === "manager" && a.status === "pending" && (
              <>
                <Button
                  variant="outline"
                  className="rounded-full"
                  disabled={busyId === a.id}
                  onClick={() => onDecline?.(a)}
                >
                  <X className="mr-1 h-4 w-4" />
                  <T>{"Decline"}</T>
                </Button>
                <Button
                  className="rounded-full"
                  disabled={busyId === a.id}
                  onClick={() => onAccept?.(a)}
                >
                  <Check className="mr-1 h-4 w-4" />
                  <T>{"Accept"}</T>
                </Button>
              </>
            )}
            {side === "owner" && a.status === "pending" && (
              <Button
                variant="outline"
                className="col-span-2 rounded-full"
                disabled={busyId === a.id}
                onClick={() => onCancel?.(a)}
              >
                <T>{"Withdraw request"}</T>
              </Button>
            )}
            {(a.status === "active" || a.status === "ended") && (
              <Button
                variant="outline"
                className={
                  side === "owner" && a.status === "active"
                    ? "rounded-full"
                    : "col-span-2 rounded-full"
                }
                onClick={() => onStatement(a)}
              >
                <FileText className="mr-1 h-4 w-4" />
                <T>{"Statement"}</T>
              </Button>
            )}
            {side === "owner" && a.status === "active" && (
              <Button
                variant="outline"
                className="rounded-full text-destructive"
                disabled={busyId === a.id}
                onClick={() => onEnd?.(a)}
              >
                <T>{"End management"}</T>
              </Button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

function AppointDialog({
  open,
  onOpenChange,
  ownerId,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ownerId: string;
  onDone: () => void;
}) {
  const t = useT();
  const { properties } = useProperties();
  const own = useMemo(() => properties.filter((p) => p.ownerId === ownerId), [properties, ownerId]);
  const [propertyId, setPropertyId] = useState("");
  const [contact, setContact] = useState("");
  const [fee, setFee] = useState("10");
  const [rentTo, setRentTo] = useState<"owner" | "manager">("owner");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    const feePercent = Number(fee);
    if (!propertyId) return setError(t("Choose a property"));
    if (!contact.trim()) return setError(t("Enter the manager's email or phone"));
    if (!Number.isFinite(feePercent) || feePercent < 0 || feePercent > 100) {
      return setError(t("The fee is a percentage from 0 to 100"));
    }
    setError("");
    setSaving(true);
    const value = contact.trim();
    try {
      await postJson("/api/v1/manager-appointments", {
        propertyId,
        ...(value.includes("@") ? { email: value } : { phone: value }),
        feePercent,
        rentTo,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      toast.success(t("Request sent"), {
        description: t("The manager becomes responsible once they accept."),
      });
      onDone();
    } catch (err) {
      setError(isUserFacingError(err) ? t(err.message) : t("Could not send the request"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            <T>{"Appoint a property manager"}</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              {
                "They must have a Property manager account. They can do everything you can on this property except sell or delete it, approve brokers, or end the appointment."
              }
            </T>
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>{t("Property")}</Label>
            <Select value={propertyId} onValueChange={setPropertyId}>
              <SelectTrigger>
                <SelectValue placeholder={t("Choose a property")} />
              </SelectTrigger>
              <SelectContent>
                {own.map((p) => (
                  <SelectItem key={p._id} value={p._id}>
                    {p.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="manager-contact">{t("Manager's email or phone")}</Label>
            <Input
              id="manager-contact"
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder="manager@example.com / +254712345678"
              autoComplete="off"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="manager-fee">{t("Management fee (% of rent collected)")}</Label>
              <Input
                id="manager-fee"
                type="number"
                inputMode="decimal"
                min={0}
                max={100}
                step="0.5"
                value={fee}
                onChange={(e) => setFee(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>{t("Tenants pay rent to")}</Label>
              <Select value={rentTo} onValueChange={(v) => setRentTo(v as "owner" | "manager")}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="owner">{t("My account")}</SelectItem>
                  <SelectItem value="manager">{t("The manager's account")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            {rentTo === "manager"
              ? t(
                  "Tenants pay into the manager's M-Pesa. The manager records the money they send you and you confirm it.",
                )
              : t(
                  "Tenants pay into your account. The statement shows the fee you owe the manager.",
                )}
          </p>
          <div className="space-y-2">
            <Label htmlFor="manager-note">{t("Note (optional)")}</Label>
            <Textarea
              id="manager-note"
              value={note}
              maxLength={2000}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>
            <T>{"Cancel"}</T>
          </Button>
          <Button disabled={saving} onClick={() => void submit()}>
            <Plus className="mr-1 h-4 w-4" />
            <T>{"Send request"}</T>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EndDialog({
  appointment,
  onClose,
  onConfirm,
}: {
  appointment: Appointment | null;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const t = useT();
  const [reason, setReason] = useState("");
  return (
    <AlertDialog open={appointment !== null} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            <T>{"End management?"}</T>
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t(
              "{name} and the staff they put on {home} lose access now. Their open tasks go back to your team or to you.",
              {
                name: appointment?.managerName || t("The manager"),
                home: appointment?.propertyTitle || t("this property"),
              },
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <Textarea
          value={reason}
          maxLength={500}
          placeholder={t("Reason (optional)")}
          onChange={(e) => setReason(e.target.value)}
        />
        <AlertDialogFooter>
          <AlertDialogCancel>
            <T>{"Cancel"}</T>
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              onConfirm(reason.trim());
              setReason("");
            }}
          >
            <T>{"End management"}</T>
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
