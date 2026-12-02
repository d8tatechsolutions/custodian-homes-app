"use client";

import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { T } from "@/components/i18n/T";

interface Props {
  label: string;
  value: string | number;
  hint?: string;
  icon: LucideIcon;
  delay?: number;
  href?: string;
}

/**
 * Long values (large money sums such as "KES 12,450,000") step down in size so
 * the full amount always fits the card, even in a half-width card on a phone.
 * Amounts are never abbreviated: they may wrap after "KES" instead.
 */
export function statValueSize(text: string): string {
  if (text.length <= 6) return "text-3xl";
  if (text.length <= 9) return "text-2xl";
  if (text.length <= 13) return "text-xl";
  return "text-lg";
}

export const StatCard = ({ label, value, hint, icon: Icon, href }: Props) => {
  const text = String(value);
  const card = (
    <div
      className={`group relative h-full overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-soft sm:p-5 transition-all hover:shadow-elevated ${
        href ? "cursor-pointer" : ""
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 pt-0.5 text-xs text-muted-foreground sm:text-sm">
          <T>{label ?? ""}</T>
        </p>
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary transition-transform group-hover:scale-110 sm:h-10 sm:w-10">
          <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
        </div>
      </div>
      <p
        className={`font-display ${statValueSize(text)} break-words font-semibold tabular-nums tracking-tight`}
      >
        {value}
      </p>
      {hint && (
        <p className="mt-1 text-xs text-muted-foreground">
          <T>{hint ?? ""}</T>
        </p>
      )}
    </div>
  );
  return href ? <Link href={href}>{card}</Link> : card;
};
