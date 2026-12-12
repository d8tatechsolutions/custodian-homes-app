"use client";

import { CreditCard, Heart, Home, KeyRound, Tag } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AccountMenu } from "@/components/AccountMenu";
import { NotificationsBell } from "@/components/NotificationsBell";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { useReleaseFlags } from "@/hooks/use-fx";
import { savedHrefFor } from "@/lib/account-links";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { Logo } from "./Logo";
import { MobileNav, type NavItem } from "./MobileNav";
import { ThemeToggle } from "./ThemeToggle";

const HOMES = "Homes";
const ABOUT = "Custodian Homes";

/**
 * The public menu, the same for visitors and signed-in people (decision
 * 2026-12-05): Home; homes to rent, to buy and saved; then Pricing. "Saved"
 * opens the person's own list (`savedHrefFor`), so no page is repeated. On
 * phones the links sit under their group heading with an icon and a hint.
 */
export function publicMenuLinks(options: {
  marketplace: boolean;
  role?: string | null;
}): NavItem[] {
  const savedHref = savedHrefFor(options.role);
  const onAccount = savedHref !== "/saved";
  return [
    { href: "/", label: "Home", icon: Home },
    {
      href: "/properties",
      label: "Find a Home",
      hint: "Homes to rent",
      icon: KeyRound,
      group: HOMES,
    },
    ...(options.marketplace
      ? [
          {
            href: "/marketplace",
            label: "Marketplace",
            hint: "Homes to buy",
            icon: Tag,
            group: HOMES,
          },
        ]
      : []),
    {
      href: savedHref,
      label: "Saved",
      hint: onAccount ? "Saved to your account" : "Saved on this device",
      icon: Heart,
      group: HOMES,
    },
    {
      href: "/pricing",
      label: "Pricing",
      hint: "Plans for owners and managers",
      icon: CreditCard,
      group: ABOUT,
    },
  ];
}

/**
 * The top bar on every page. Signed in, it adds the notifications bell and the
 * account menu (Dashboard, Settings, Sign out). Inside a dashboard
 * (`inDashboard`) the phone menu button is left out: below 1024px these links
 * sit in the account menu (decision 2026-12-06), and the dashboard's own menu
 * holds only dashboard pages.
 */
export const SiteHeader = ({ inDashboard = false }: { inDashboard?: boolean }) => {
  const pathname = usePathname();
  const { user } = useAuth();
  const t = useT();
  const { flags } = useReleaseFlags();
  const links = publicMenuLinks({ marketplace: flags.brokerBids, role: user?.role });

  return (
    <header className="sticky top-0 z-40 border-b border-border/50 bg-background/80 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
      <div className="container flex h-16 items-center justify-between gap-3">
        <Logo />
        <nav aria-label={t("Main menu")} className="hidden items-center gap-1 lg:flex">
          {links.map((l) => {
            const active = pathname === l.href;
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "whitespace-nowrap rounded-full px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground lg:px-4",
                  active && "bg-muted text-foreground",
                )}
              >
                {t(l.label)}
              </Link>
            );
          })}
        </nav>
        <div className="flex shrink-0 items-center gap-2">
          <ThemeToggle className="hidden sm:inline-flex" />
          {user ? (
            <>
              <NotificationsBell />
              <AccountMenu
                user={user}
                siteLinks={inDashboard ? links : undefined}
                inDashboard={inDashboard}
              />
            </>
          ) : (
            <>
              <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
                <Link href="/auth">{t("Sign in")}</Link>
              </Button>
              {/* Tablets only (640–1023px): there the links sit in the menu. From 1024px the
                  links show in the bar, so the button would repeat Find a Home (decision 2026-12-06). */}
              <Button asChild size="sm" className="hidden rounded-full sm:inline-flex lg:hidden">
                <Link href="/properties">{t("Find a Home")}</Link>
              </Button>
            </>
          )}
          {inDashboard ? null : <MobileNav links={links} signedIn={Boolean(user)} />}
        </div>
      </div>
    </header>
  );
};
