"use client";

import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { StatusBadge, type StatusTone } from "@/components/common/StatusBadge";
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
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatDate, formatKES } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import { cn } from "@/lib/utils";

/** Small building blocks shared by the sales-system screens. */

export const money = (value: number | null | undefined) =>
  value === null || value === undefined ? "—" : formatKES(value);

export const day = (value: string | null | undefined) =>
  value ? formatDate(value, { day: "numeric", month: "short", year: "numeric" }) : "—";

export const dayTime = (value: string | null | undefined) =>
  value
    ? formatDate(value, {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Africa/Nairobi",
      })
    : "—";

/** Runs a save with a toast; the server's own words are shown, never a browser fault. */
export function useAction() {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async <R,>(work: () => Promise<R>, done?: string): Promise<R | undefined> => {
      setBusy(true);
      try {
        const result = await work();
        if (done) toast.success(t(done));
        return result;
      } catch (error) {
        toast.error(isUserFacingError(error) ? t(error.message) : t("Something went wrong"));
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [t],
  );
  return { busy, run };
}

export function Section({
  title,
  description,
  actions,
  children,
  className,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("rounded-2xl border border-border bg-card p-4 sm:p-5", className)}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-display text-lg">
            <T>{title}</T>
          </h2>
          {description && (
            <p className="text-sm text-muted-foreground">
              <T>{description}</T>
            </p>
          )}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label>
        <T>{label}</T>
      </Label>
      {children}
      {hint && (
        <p className="text-xs text-muted-foreground">
          <T>{hint}</T>
        </p>
      )}
    </div>
  );
}

/** A select of `[value, English label]` pairs, labels translated. */
export function Choice({
  value,
  onChange,
  options,
  placeholder,
  className,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  options: readonly (readonly [string, string])[];
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
}) {
  const t = useT();
  return (
    <Select value={value || undefined} onValueChange={onChange}>
      <SelectTrigger className={className} aria-label={ariaLabel ? t(ariaLabel) : undefined}>
        <SelectValue placeholder={placeholder ? t(placeholder) : undefined} />
      </SelectTrigger>
      <SelectContent>
        {options.map(([v, label]) => (
          <SelectItem key={v} value={v}>
            {t(label)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** A dialog with a form: scrolls within the screen, one save button. */
export function FormDialog({
  open,
  title,
  description,
  onClose,
  onSubmit,
  submitLabel = "Save",
  busy,
  children,
  destructive,
}: {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  onSubmit: () => void;
  submitLabel?: string;
  busy?: boolean;
  children: ReactNode;
  destructive?: boolean;
}) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t(title)}</DialogTitle>
          {description && <DialogDescription>{t(description)}</DialogDescription>}
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy) onSubmit();
          }}
        >
          {children}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              <T>{"Cancel"}</T>
            </Button>
            <Button type="submit" disabled={busy} variant={destructive ? "destructive" : "default"}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {t(submitLabel)}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const STATE_TONES: Record<string, StatusTone> = {
  available: "success",
  held: "warning",
  reserved: "info",
  booked: "info",
  sold: "neutral",
  blocked: "muted",
  withheld: "muted",
  allocated: "muted",
  confirmed: "info",
  requested: "warning",
  cancelled: "danger",
  declined: "danger",
  pending: "warning",
  approved: "success",
  rejected: "danger",
  withdrawn: "muted",
  hot: "danger",
  warm: "warning",
  cold: "info",
  open: "warning",
  assigned: "info",
  fixed: "success",
  closed: "muted",
  done: "success",
  waiting: "warning",
  with_staff: "info",
  served: "muted",
  queued: "warning",
  sending: "info",
  sent: "success",
  won: "success",
  lost: "muted",
  verified: "success",
  failed: "danger",
  in_review: "warning",
  started: "info",
  checked: "success",
  uploaded: "info",
  missing: "muted",
};

/** A status with the app's colours; `label` is the English words (translated here). */
export function Pill({ status, label }: { status: string; label: string }) {
  return (
    <StatusBadge tone={STATE_TONES[status] ?? "neutral"}>
      <T>{label}</T>
    </StatusBadge>
  );
}

/** Label/value rows for summaries. */
export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
      {rows.map(([label, value]) => (
        <div
          key={label}
          className="flex min-w-0 justify-between gap-3 border-b border-border/60 pb-1.5"
        >
          <dt className="text-muted-foreground">
            <T>{label}</T>
          </dt>
          <dd className="min-w-0 break-words text-right font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Loading() {
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" />
      <T>{"Loading…"}</T>
    </p>
  );
}

/** Amount input: digits only, shown as typed. */
export const amountProps = {
  inputMode: "decimal" as const,
  type: "number" as const,
  min: 0,
  step: "0.01",
};
