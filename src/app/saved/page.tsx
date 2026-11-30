import type { Metadata } from "next";
import { SavedOnDevice } from "@/components/favourites/SavedOnDevice";
import { MarketingShell } from "@/components/MarketingShell";
import { BRAND_TITLE_TEMPLATE } from "@/lib/brand";

export const metadata: Metadata = {
  title: { default: "Saved homes", template: BRAND_TITLE_TEMPLATE },
  description: "Homes and units you saved on this device.",
  // Each visitor's own list: nothing here for search engines.
  robots: { index: false, follow: false },
};

export default function SavedPage() {
  return (
    <MarketingShell>
      <SavedOnDevice />
    </MarketingShell>
  );
}
