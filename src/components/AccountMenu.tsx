"use client";

import { LayoutDashboard, LogOut, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import type { NavItem } from "@/components/MobileNav";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { type AuthUser, useAuth } from "@/hooks/use-auth";
import { dashboardHrefFor, settingsHrefFor } from "@/lib/account-links";
import { useT } from "@/lib/i18n/client";
import { roleLabel } from "@/lib/role-labels";

/** The first letter of the name (or email), for the round account button. */
function initial(user: AuthUser): string {
  const source = user.name?.trim() || user.email?.trim() || "?";
  return source.slice(0, 1).toUpperCase();
}

/**
 * The signed-in person's menu in the top bar (decision 2026-12-05): who is
 * signed in, then Dashboard, Settings and Sign out. Shown on every page, so
 * the dashboard and the public pages share one place for these.
 *
 * Inside a dashboard (`siteLinks` given), the site's own links (Home, Find a
 * Home, Marketplace, Saved, Pricing) are listed here below 1024px, where the
 * top bar hides them (decision 2026-12-06): the dashboard menu holds only
 * dashboard pages. There Dashboard is left out too: the dashboard menu's
 * Overview opens the same page (decision 2026-12-12).
 */
export function AccountMenu({
  user,
  siteLinks,
  inDashboard = false,
}: {
  user: AuthUser;
  siteLinks?: NavItem[];
  inDashboard?: boolean;
}) {
  const { signOut } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const t = useT();
  const [signingOut, setSigningOut] = useState(false);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      // Wait for the server to clear the cookie before leaving, so the next page
      // never renders with the old session. signOut shows its own toast.
      await signOut();
      router.replace("/");
    } finally {
      setSigningOut(false);
    }
  };

  const role = t(roleLabel(user.role, user.staffTitle, user.accountType));
  const contact = user.email || user.phone || "";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          className="rounded-full font-display text-sm font-semibold"
          aria-label={t("Account menu")}
        >
          <span aria-hidden="true">{initial(user)}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="space-y-0.5">
          <span className="block truncate text-sm font-semibold">{user.name || contact}</span>
          {contact && user.name ? (
            <span className="block truncate text-xs font-normal text-muted-foreground">
              {contact}
            </span>
          ) : null}
          {role ? (
            <span className="mt-1 inline-block rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
              {role}
            </span>
          ) : null}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {inDashboard ? null : (
          <DropdownMenuItem asChild>
            <Link href={dashboardHrefFor(user.role)}>
              <LayoutDashboard aria-hidden="true" />
              {t("Dashboard")}
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem asChild>
          <Link href={settingsHrefFor(user.role)}>
            <Settings aria-hidden="true" />
            {t("Settings")}
          </Link>
        </DropdownMenuItem>
        {siteLinks?.length ? (
          <div className="lg:hidden">
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-[11px] font-medium uppercase tracking-widest text-muted-foreground">
              {t("Custodian Homes")}
            </DropdownMenuLabel>
            {siteLinks.map((link) => {
              const Icon = link.icon;
              return (
                <DropdownMenuItem key={link.href} asChild>
                  <Link href={link.href} aria-current={pathname === link.href ? "page" : undefined}>
                    {Icon ? <Icon aria-hidden="true" /> : null}
                    {t(link.label)}
                  </Link>
                </DropdownMenuItem>
              );
            })}
          </div>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={signingOut}
          onSelect={(event) => {
            event.preventDefault();
            void handleSignOut();
          }}
        >
          <LogOut aria-hidden="true" />
          {t("Sign out")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
