import type { ReactNode } from "react";
import { LanguageToggle } from "@/components/i18n/LanguageToggle";
import { T } from "@/components/i18n/T";
import { CurrencyPicker, RatesCredit } from "@/components/money/CurrencyPicker";
import { BRAND } from "@/lib/brand";
import { cn } from "@/lib/utils";

/**
 * The lines at the bottom of every page: the language switch and the currency
 * prices show in, then © Custodian Homes. Public pages add the social icons;
 * sign-in pages and dashboards show it on its own, centred.
 */
export function FooterBar({ className, children }: { className?: string; children?: ReactNode }) {
  const wide = Boolean(children);
  return (
    <div className={cn("flex flex-col gap-4", className)}>
      {/* Phones: the icons, then the two pills, edge to edge. Wider: one line. */}
      <div
        className={cn(
          "flex flex-col-reverse gap-4 sm:flex-row sm:items-center",
          wide ? "sm:justify-between" : "sm:justify-center",
        )}
      >
        <div className={cn("flex items-center gap-2", wide ? "justify-between" : "justify-center")}>
          <LanguageToggle />
          <CurrencyPicker />
        </div>
        {children}
      </div>
      <p
        className={cn(
          "flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs leading-5 text-muted-foreground",
          wide ? "justify-between" : "justify-center",
        )}
      >
        <span>
          © {new Date().getFullYear()} <T>{BRAND.name}</T>
        </span>
        <RatesCredit />
      </p>
    </div>
  );
}
