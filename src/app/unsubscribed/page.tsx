import type { Metadata } from "next";
import Link from "next/link";
import { T } from "@/components/i18n/T";
import { MarketingShell } from "@/components/MarketingShell";
import { Button } from "@/components/ui/button";
import { BRAND_TITLE_TEMPLATE } from "@/lib/brand";

export const metadata: Metadata = {
  title: { default: "Unsubscribed", template: BRAND_TITLE_TEMPLATE },
  robots: { index: false, follow: false },
};

export default async function UnsubscribedPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; developer?: string }>;
}) {
  const { error, developer } = await searchParams;
  // A developer's offers (sales system opt-out) or the platform's marketing emails.
  const fromDeveloper = developer === "1";
  return (
    <MarketingShell>
      <section className="container py-16 md:py-24">
        <div className="mx-auto max-w-md rounded-2xl border border-border bg-card p-8 text-center shadow-soft">
          <h1 className="font-display text-2xl font-semibold">
            <T>{error ? "This link didn't work" : "You're unsubscribed"}</T>
          </h1>
          <p className="mt-3 text-sm text-muted-foreground">
            <T>
              {error
                ? fromDeveloper
                  ? "It may be incomplete. Reply to the developer's message to ask them to stop."
                  : "It may be incomplete. You can turn marketing emails off any time in Settings → Notifications."
                : fromDeveloper
                  ? "This developer won't send you offers or news any more. Messages about a home you bought still arrive."
                  : "You won't get marketing emails from us any more. Emails about your account, rent and requests still arrive."}
            </T>
          </p>
          <div className="mt-6 grid gap-2 sm:flex sm:justify-center">
            <Button asChild className="rounded-full">
              <Link href="/properties">
                <T>{"Find a home"}</T>
              </Link>
            </Button>
            <Button asChild variant="outline" className="rounded-full">
              <Link href="/auth">
                <T>{"Sign in"}</T>
              </Link>
            </Button>
          </div>
        </div>
      </section>
    </MarketingShell>
  );
}
