import type { Metadata } from "next";
import { ProjectEnquiry } from "@/components/crm/public/ProjectEnquiry";
import { MarketingShell } from "@/components/MarketingShell";
import { BRAND_TITLE_TEMPLATE } from "@/lib/brand";

export const metadata: Metadata = {
  title: { default: "New homes", template: BRAND_TITLE_TEMPLATE },
  robots: { index: false, follow: false },
};

/** A developer's project or campaign link (CRM, decision 2026-12-10); `?b=` credits a broker. */
export default async function ProjectLinkPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ b?: string }>;
}) {
  const { code } = await params;
  const { b } = await searchParams;
  return (
    <MarketingShell>
      <section className="container py-10 md:py-16">
        <ProjectEnquiry
          code={code.slice(0, 24)}
          broker={/^[a-f0-9]{24}$/.test(b ?? "") ? (b as string) : ""}
        />
      </section>
    </MarketingShell>
  );
}
