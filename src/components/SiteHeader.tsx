"use client";

import { CreditCard, Heart, Home, KeyRound, LayoutDashboard, Tag } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { useReleaseFlags } from "@/hooks/use-fx";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { Logo } from "./Logo";
import { MobileNav, type NavItem } from "./MobileNav";
import { ThemeToggle } from "./ThemeToggle";

const HOMES = "Homes";
const ABOUT = "Custodian Homes";

const dashboardPaths: Record<string, string> = {
  tenant: "/dashboard/tenant",
  caretaker: "/dashboard/caretaker",
  custodian: "/dashboard/custodian",
  owner: "/dashboard/admin",
  admin: "/dashboard/admin",
  broker: "/dashboard/broker",
  "system-admin": "/dashboard/system-admin",
};

/**
 * Public menu, in this order on every screen: Home; homes to rent, to buy and
 * saved; then Pricing. On phones the links sit under their group heading with
 * an icon and a short hint.
 */
function menuLinks(options: { marketplace: boolean; dashboardHref?: string }): NavItem[] {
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
    // Signed out: "Saved" lists the homes saved on this device (tenants use their Favourites page).
    options.dashboardHref
      ? { href: options.dashboardHref, label: "Dashboard", icon: LayoutDashboard, group: HOMES }
      : { href: "/saved", label: "Saved", hint: "Saved on this device", icon: Heart, group: HOMES },
    {
      href: "/pricing",
      label: "Pricing",
      hint: "Plans for owners and managers",
      icon: CreditCard,
      group: ABOUT,
    },
  ];
}

export const SiteHeader = () => {
  const pathname = usePathname();
  const { user } = useAuth();
  const t = useT();
  const { flags } = useReleaseFlags();

  const dashboardHref = user ? (dashboardPaths[user.role] ?? "/dashboard/tenant") : undefined;
  const links = menuLinks({ marketplace: flags.brokerBids, dashboardHref });

  return (
    <header className="sticky top-0 z-40 border-b border-border/50 bg-background/80 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
      <div className="container flex h-16 items-center justify-between">
        <Logo />
        <nav className="hidden items-center gap-1 md:flex">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className={cn(
                "rounded-full px-3 py-2 text-sm font-medium lg:px-4 text-muted-foreground transition-colors hover:text-foreground",
                pathname === l.href && "bg-muted text-foreground",
              )}
            >
              {t(l.label)}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <ThemeToggle className="hidden sm:inline-flex" />
          {user ? (
            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
              <Link href={dashboardHref ?? "/dashboard/tenant"}>{t("Dashboard")}</Link>
            </Button>
          ) : (
            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
              <Link href="/auth">{t("Sign in")}</Link>
            </Button>
          )}
          {/* Tablets show "Find a Home" in the menu links; the button returns on wide screens. */}
          <Button
            asChild
            size="sm"
            className="hidden rounded-full sm:inline-flex md:hidden lg:inline-flex"
          >
            <Link href="/properties">{t("Find a Home")}</Link>
          </Button>
          <MobileNav links={links} dashboardHref={dashboardHref} />
        </div>
      </div>
    </header>
  );
};
