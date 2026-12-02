import type { Metadata } from "next";
import { LegalDocument } from "@/components/legal/LegalDocument";
import { MarketingShell } from "@/components/MarketingShell";
import { BRAND, BRAND_TITLE_TEMPLATE } from "@/lib/brand";
import { PRIVACY } from "@/lib/legal/privacy";

export const metadata: Metadata = {
  title: { default: "Privacy Policy", template: BRAND_TITLE_TEMPLATE },
  description: `Privacy Policy for ${BRAND.name}.`,
};

export default function PrivacyPage() {
  return (
    <MarketingShell>
      <LegalDocument docs={PRIVACY} />
    </MarketingShell>
  );
}
