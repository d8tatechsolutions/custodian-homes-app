import type { Metadata } from "next";
import { OfficeCheckIn } from "@/components/crm/public/OfficeCheckIn";
import { MarketingShell } from "@/components/MarketingShell";
import { BRAND_TITLE_TEMPLATE } from "@/lib/brand";

export const metadata: Metadata = {
  title: { default: "Check in", template: BRAND_TITLE_TEMPLATE },
  robots: { index: false, follow: false },
};

/** A developer's office QR code: visitors check themselves in (CRM, decision 2026-12-10). */
export default async function OfficeCheckInPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return (
    <MarketingShell>
      <section className="container py-10 md:py-16">
        <OfficeCheckIn code={code.slice(0, 40)} />
      </section>
    </MarketingShell>
  );
}
