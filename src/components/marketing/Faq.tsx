import { ChevronDown } from "lucide-react";
import { T } from "@/components/i18n/T";

const faqs = [
  {
    q: "How do I find a home on the platform?",
    a: "To rent, browse Find a Home, filter by type, location and price, then open a home to see the details and apply. To buy, see the homes for sale on the Marketplace.",
  },
  {
    q: "Who can use the platform?",
    a: "Tenants, caretakers and property owners each get a tailored dashboard. Sign up and choose your role during onboarding.",
  },
  {
    q: "How are payments handled?",
    a: "Each lease gets its rent invoices in the dashboard. Where the landlord has set it up, tenants can pay online by M-Pesa or card; other payments are recorded by the landlord's team. Receipts and balances stay in the dashboard.",
  },
  {
    q: "Can I manage multiple properties?",
    a: "Yes. Owners see all their properties, blocks, units and tenants in one place, with reports, and can add custodians and caretakers to help manage them.",
  },
  {
    q: "Is my data secure?",
    a: "Yes. Every connection is encrypted, accounts are protected by a password, and each person only sees what their role needs. See our Privacy page.",
  },
  {
    q: "How do I contact support?",
    a: "Use the Contact page or email info@custodianhomes.co.ke. We respond within one business day.",
  },
];

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: faqs.map((f) => ({
    "@type": "Question",
    name: f.q,
    acceptedAnswer: { "@type": "Answer", text: f.a },
  })),
};

/**
 * The FAQ list. On the home page it carries its own section heading; the FAQ page
 * passes `asPage` so the list's heading is the page's only heading (it was shown twice).
 */
export const Faq = ({ asPage = false }: { asPage?: boolean }) => {
  const Heading = asPage ? "h1" : "h2";
  return (
    <section className={asPage ? "" : "border-t border-border"}>
      <script
        type="application/ld+json"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: static, trusted content
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <div className={asPage ? "container pb-12 pt-16 md:pt-24" : "container py-20"}>
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-medium uppercase tracking-widest text-primary">
            <T>{"FAQ"}</T>
          </p>
          <Heading className="mt-2 font-display text-3xl font-semibold tracking-tight text-balance md:text-5xl">
            <T>{asPage ? "Frequently asked questions" : "Questions, answered."}</T>
          </Heading>
        </div>
        <div className="mx-auto mt-12 max-w-3xl divide-y divide-border rounded-2xl border border-border bg-card">
          {faqs.map((f) => (
            <details key={f.q} className="group px-6 py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-left font-medium text-foreground [&::-webkit-details-marker]:hidden">
                <span>
                  <T>{f.q}</T>
                </span>
                <ChevronDown
                  className="h-5 w-5 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <p className="mt-3 text-sm text-muted-foreground">
                <T>{f.a}</T>
              </p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
};
