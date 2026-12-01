"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LanguageToggle } from "@/components/i18n/LanguageToggle";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { useReleaseFlags } from "@/hooks/use-fx";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { Logo } from "./Logo";
import { MobileNav } from "./MobileNav";
import { ThemeToggle } from "./ThemeToggle";

const publicLinks = [
  { href: "/", label: "Home" },
  { href: "/properties", label: "Find a Home" },
  { href: "/pricing", label: "Pricing" },
];

const dashboardLinks: Record<string, { href: string; label: string }> = {
  tenant: { href: "/dashboard/tenant", label: "Dashboard" },
  caretaker: { href: "/dashboard/caretaker", label: "Dashboard" },
  custodian: { href: "/dashboard/custodian", label: "Dashboard" },
  owner: { href: "/dashboard/admin", label: "Dashboard" },
  admin: { href: "/dashboard/admin", label: "Dashboard" },
  broker: { href: "/dashboard/broker", label: "Dashboard" },
  "system-admin": { href: "/dashboard/system-admin", label: "Dashboard" },
};

export const SiteHeader = () => {
  const pathname = usePathname();
  const { user } = useAuth();
  const t = useT();
  const { flags } = useReleaseFlags();

  // Signed out: "Saved" lists the homes saved on this device (tenants use their Favourites page).
  const links = [
    ...publicLinks,
    ...(flags.brokerBids ? [{ href: "/marketplace", label: "Marketplace" }] : []),
    ...(user?.role ? [dashboardLinks[user.role]] : [{ href: "/saved", label: "Saved" }]),
  ];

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
          <LanguageToggle className="hidden sm:inline-flex" />
          <ThemeToggle className="hidden sm:inline-flex" />
          {user ? (
            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
              <Link href={dashboardLinks[user.role]?.href ?? "/dashboard/tenant"}>
                {t("Dashboard")}
              </Link>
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
          <MobileNav
            links={links}
            dashboardHref={
              user ? (dashboardLinks[user.role]?.href ?? "/dashboard/tenant") : undefined
            }
          />
        </div>
      </div>
    </header>
  );
};
