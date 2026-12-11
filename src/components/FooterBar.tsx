import type { ReactNode } from "react";
import { LanguageToggle } from "@/components/i18n/LanguageToggle";
import { T } from "@/components/i18n/T";
import { CurrencyPicker, RatesCredit } from "@/components/money/CurrencyPicker";
import { BRAND } from "@/lib/brand";
import { cn } from "@/lib/utils";

/**
 * The line at the bottom of every page: © Custodian Homes the language
 * switch and the currency prices show in. Public pages add the social icons; sign-in pages and
 * dashboards show it on its own.
 */
export function FooterBar({ className, children }: { className?: string; children?: ReactNode }) {
  return (
    <div
      className={cn(
        "flex flex-col-reverse items-center gap-4 sm:flex-row",
        children ? "justify-between" : "justify-center",
        className,
      )}
    >
      {/* The language switch, with the © line below it. */}
      <div className={cn("flex flex-col items-center gap-2", children ? "sm:items-start" : "")}>
        <div
          className={cn(
            "flex flex-wrap items-center justify-center gap-2",
            children ? "sm:justify-start" : "",
          )}
        >
          <LanguageToggle />
          <CurrencyPicker />
        </div>
        <p
          className={cn(
            "flex flex-wrap items-center justify-center gap-x-3 text-sm text-muted-foreground",
            children ? "sm:justify-start" : "",
          )}
        >
          <span>
            © {new Date().getFullYear()} <T>{BRAND.name}</T>
          </span>
          <RatesCredit />
        </p>
      </div>
      {children}
    </div>
  );
}
