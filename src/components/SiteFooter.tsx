import Link from "next/link";
import { FooterBar } from "@/components/FooterBar";
import { T } from "@/components/i18n/T";
import { SocialLinks } from "@/components/SocialLinks";
import { BRAND } from "@/lib/brand";
import { Logo } from "./Logo";

const GROUPS: { title: string; links: { label: string; href: string }[] }[] = [
  {
    title: "Explore",
    links: [
      { label: "Find a home", href: "/properties" },
      { label: "Saved homes", href: "/saved" },
      { label: "Pricing", href: "/pricing" },
      { label: "List your property", href: "/auth?tab=signup&role=owner" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "About", href: "/about" },
      { label: "FAQ", href: "/faq" },
      { label: "Contact", href: "/contact" },
    ],
  },
  {
    title: "Legal",
    links: [
      { label: "Terms", href: "/terms" },
      { label: "Privacy", href: "/privacy" },
    ],
  },
];

export const SiteFooter = () => {
  return (
    <footer className="border-t border-border bg-background">
      <div className="container py-12 md:py-14">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <Logo />
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-muted-foreground">
              <T>{`${BRAND.tagline}. Homes to rent, and the tools to run them, in one place.`}</T>
            </p>
          </div>

          {/* Three short columns side by side on every width (they fit at 390px). */}
          <nav
            aria-label="Footer"
            className="grid grid-cols-[auto_auto_auto] justify-between gap-6 lg:col-span-8 lg:grid-cols-3 lg:gap-8"
          >
            {GROUPS.map((group) => (
              <div key={group.title}>
                <h3 className="text-sm font-semibold text-foreground">
                  <T>{group.title}</T>
                </h3>
                <ul className="mt-3 space-y-2.5">
                  {group.links.map((l) => (
                    <li key={l.href}>
                      <Link
                        href={l.href}
                        className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                      >
                        <T>{l.label}</T>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        <FooterBar className="mt-10 border-t border-border pt-6">
          {/* The icons line up with the edges of the page, not their own padding. */}
          <SocialLinks className="-mx-[11px] justify-between sm:mr-[-11px] sm:ml-0 sm:justify-end" />
        </FooterBar>
      </div>
    </footer>
  );
};
