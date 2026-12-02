import type { Metadata } from "next";
import { T } from "@/components/i18n/T";
import { MarketingShell } from "@/components/MarketingShell";
import { Faq } from "@/components/marketing/Faq";
import { BRAND, BRAND_TITLE_TEMPLATE } from "@/lib/brand";

export const metadata: Metadata = {
  title: { default: "FAQ", template: BRAND_TITLE_TEMPLATE },
  description: `Frequently asked questions about ${BRAND.name}.`,
};

export default function FaqPage() {
  return (
    <MarketingShell>
      <Faq asPage />
      <section className="container pb-20">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-muted-foreground">
            <T>{"Still have questions?"}</T>{" "}
            <a href="/contact" className="font-medium text-primary hover:underline">
              <T>{"Contact us"}</T>
            </a>
            .
          </p>
        </div>
      </section>
    </MarketingShell>
  );
}
