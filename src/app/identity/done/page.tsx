import type { Metadata } from "next";
import Link from "next/link";
import { T } from "@/components/i18n/T";
import { MarketingShell } from "@/components/MarketingShell";
import { Button } from "@/components/ui/button";
import { BRAND_TITLE_TEMPLATE } from "@/lib/brand";

export const metadata: Metadata = {
  title: { default: "Identity check", template: BRAND_TITLE_TEMPLATE },
  robots: { index: false, follow: false },
};

/** Where Didit sends people back after an identity check; the result arrives separately. */
export default function IdentityDonePage() {
  return (
    <MarketingShell>
      <section className="container py-16 md:py-24">
        <div className="mx-auto max-w-md rounded-2xl border border-border bg-card p-8 text-center shadow-soft">
          <h1 className="font-display text-2xl font-semibold">
            <T>{"Thank you"}</T>
          </h1>
          <p className="mt-3 text-sm text-muted-foreground">
            <T>
              {
                "Your identity check was sent. The result usually shows within a few minutes; we'll let you know."
              }
            </T>
          </p>
          <Button asChild className="mt-6 rounded-full">
            <Link href="/dashboard">
              <T>{"Go to my dashboard"}</T>
            </Link>
          </Button>
        </div>
      </section>
    </MarketingShell>
  );
}
