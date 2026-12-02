import type { Metadata } from "next";
import { LegalDocument } from "@/components/legal/LegalDocument";
import { MarketingShell } from "@/components/MarketingShell";
import { BRAND, BRAND_TITLE_TEMPLATE } from "@/lib/brand";
import { TERMS } from "@/lib/legal/terms";

export const metadata: Metadata = {
  title: { default: "Terms of Service", template: BRAND_TITLE_TEMPLATE },
  description: `Terms of Service for ${BRAND.name}.`,
};

export default function TermsPage() {
  return (
    <MarketingShell>
      <LegalDocument docs={TERMS} />
    </MarketingShell>
  );
}
