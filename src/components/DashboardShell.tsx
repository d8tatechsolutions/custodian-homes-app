"use client";

import type { LucideIcon } from "lucide-react";
import { ChevronDown, Menu } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { findGroupForPath, groupNavItems } from "@/config/dashboardNav";
import { useNavAccordion } from "@/contexts/NavAccordionContext";
import { useAuth } from "@/hooks/use-auth";
import { useReleaseFlags } from "@/hooks/use-fx";
import { BRAND } from "@/lib/brand";
import type { ReleaseFlags } from "@/lib/feature-flags";
import { useT } from "@/lib/i18n/client";
import { roleLabel } from "@/lib/role-labels";
import { cn } from "@/lib/utils";
import { FooterBar } from "./FooterBar";
import { Logo } from "./Logo";
import { SearchBar } from "./SearchBar";
import { publicMenuLinks, SiteHeader } from "./SiteHeader";
import { ThemeToggle } from "./ThemeToggle";

export interface DashNavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  group?: string;
  /** Only shown when this release flag is on (see `lib/feature-flags.ts`). */
  releaseFlag?: keyof ReleaseFlags;
  /** Owner accounts: only shown to these account types. */
  accountTypes?: ("owner" | "manager" | "developer")[];
}

interface Props {
  roleName: string;
  nav: DashNavItem[];
  title: string;
  subtitle?: string;
  children: ReactNode;
}

type Surface = "desktop" | "mobile";

export const DashboardShell = ({
  roleName: roleNameProp,
  nav: allNav,
  title,
  subtitle,
  children,
}: Props) => {
  const { flags } = useReleaseFlags();
  const { user } = useAuth();
  const accountType = (user?.accountType || "owner") as "owner" | "manager" | "developer";
  const nav = useMemo(
    () =>
      allNav.filter(
        (item) =>
          (!item.releaseFlag || flags[item.releaseFlag]) &&
          (!item.accountTypes || item.accountTypes.includes(accountType)),
      ),
    [allNav, flags, accountType],
  );
  const pathname = usePathname();
  const t = useT();
  // The top bar's links, repeated only in the phone menu (the bar shows them from tablet width up).
  const publicLinks = publicMenuLinks({ marketplace: flags.brokerBids, role: user?.role });
  // A caretaker the owner marked as their managing agent is shown as "Agent".
  // Owner accounts read Owner, Property manager or Developer (decision 2026-12-03).
  const roleName =
    roleNameProp === "Caretaker" && user?.role === "caretaker" && user.staffTitle === "agent"
      ? "Agent"
      : roleNameProp === "Owner" && user?.role === "admin" && user.accountType
        ? roleLabel("admin", "", user.accountType)
        : roleNameProp;
  const { openGroup, setOpenGroup } = useNavAccordion();
  const [mobileOpen, setMobileOpen] = useState(false);

  const groups = groupNavItems(nav);
  const ungrouped = nav.filter((item) => !item.group);

  const previousOpen = useRef<string | null>(openGroup);
  const lastPathname = useRef<string | null>(null);
  const triggerRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const panelRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    if (lastPathname.current === pathname) return;
    lastPathname.current = pathname;
    const activeGroup = findGroupForPath(groupNavItems(nav), pathname);
    if (activeGroup) setOpenGroup(activeGroup);
  }, [pathname, nav, setOpenGroup]);

  useEffect(() => {
    const previous = previousOpen.current;
    if (previous && previous !== openGroup) {
      for (const surface of ["desktop", "mobile"] as const) {
        const prefix = `${surface}-${previous}-`;
        for (const key of Object.keys(panelRefs.current)) {
          if (!key.startsWith(prefix)) continue;
          const panel = panelRefs.current[key];
          const trigger = triggerRefs.current[key];
          if (panel && trigger && panel.contains(document.activeElement)) trigger.focus();
        }
      }
    }
    previousOpen.current = openGroup;
  }, [openGroup]);

  // Inside a dashboard the logo goes to its Overview, not the public site.
  const homeHref = `/${pathname.split("/").filter(Boolean).slice(0, 2).join("/")}`;

  const isActive = (to: string) => {
    const isRoot = /^\/dashboard\/[^/]+$/.test(to);
    return isRoot ? pathname === to : pathname === to || pathname.startsWith(`${to}/`);
  };

  const toggleGroup = (id: string) => {
    setOpenGroup(openGroup === id ? null : id);
  };

  const renderItem = (item: DashNavItem, onNavigate?: () => void) => {
    const active = isActive(item.to);
    const Icon = item.icon;
    return (
      <Link
        key={`${item.to}-${item.label}`}
        href={item.to}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        className={cn(
          "group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all",
          active
            ? "bg-primary text-primary-foreground shadow-soft"
            : "text-muted-foreground hover:bg-muted hover:text-foreground",
        )}
      >
        <Icon className="h-4 w-4" />
        {t(item.label)}
      </Link>
    );
  };

  const navList = (onNavigate?: () => void, surface: Surface = "desktop") => (
    <nav aria-label={`${roleName} navigation`} className="flex flex-col gap-1">
      {ungrouped.map((item) => renderItem(item, onNavigate))}
      {groups.map((group, index) => {
        const key = `${surface}-${group.id}-${index}`;
        // One link (e.g. Overview): show it as a link, not a group to open.
        if (group.items.length === 1) return renderItem(group.items[0], onNavigate);
        // Phones: every group open, as a small heading with its links, so the
        // menu never opens as a list of closed headings.
        if (surface === "mobile") {
          return (
            <div key={key} className="flex flex-col gap-1 pt-3">
              <p className="px-3 pb-0.5 text-[11px] font-medium uppercase tracking-widest text-muted-foreground">
                {t(group.label)}
              </p>
              {group.items.map((item) => renderItem(item, onNavigate))}
            </div>
          );
        }
        const panelId = `${key}-panel`;
        const isOpen = openGroup === group.id;
        const GroupIcon = group.icon;
        return (
          <div key={key} className="flex flex-col">
            <button
              ref={(node) => {
                triggerRefs.current[key] = node;
              }}
              type="button"
              aria-expanded={isOpen}
              aria-controls={panelId}
              onClick={() => toggleGroup(group.id)}
              className={cn(
                "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-all",
                isOpen
                  ? "bg-muted text-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {GroupIcon ? <GroupIcon className="h-4 w-4" /> : null}
              <span className="flex-1">{t(group.label)}</span>
              <ChevronDown
                className={cn(
                  "h-4 w-4 shrink-0 transition-transform duration-200",
                  isOpen && "rotate-180",
                )}
                aria-hidden="true"
              />
            </button>
            <section
              ref={(node) => {
                panelRefs.current[key] = node;
              }}
              id={panelId}
              aria-label={t(group.label)}
              inert={!isOpen}
              className={cn(
                "grid transition-all duration-200 ease-out",
                isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
              )}
            >
              <div className="overflow-hidden">
                <div className="flex flex-col gap-1 py-1 pl-3">
                  {group.items.map((item) => renderItem(item, onNavigate))}
                </div>
              </div>
            </section>
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-dvh bg-background pb-[env(safe-area-inset-bottom)]">
      {/* The same top bar as the public pages (decision 2026-12-05): Home, Find a
          Home, Marketplace, Saved, Pricing, the bell and the account menu. */}
      <SiteHeader inDashboard />
      <div className="container flex gap-8 py-6">
        {/* Sticks below the 4rem top bar, with the page's 1.5rem padding above and below. */}
        <aside className="sticky top-[calc(5.5rem+env(safe-area-inset-top))] hidden h-[calc(100dvh-7rem-env(safe-area-inset-top))] w-60 shrink-0 flex-col rounded-2xl border border-border bg-card p-4 shadow-soft lg:flex">
          <div className="mb-3 px-3 pt-1 text-xs font-semibold uppercase tracking-widest text-foreground">
            {t(roleName)}
          </div>
          {/* The links scroll inside the sidebar, so an open group never pushes
              the help box past the sidebar's bottom edge. */}
          <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-2">
            {navList(undefined, "desktop")}
          </div>
          {/* Short screens: links first; the help box returns when there is room. */}
          <div className="mt-2 shrink-0 rounded-xl bg-muted/60 p-3 text-xs text-muted-foreground [@media(max-height:860px)]:hidden">
            <p className="mb-2 font-medium text-foreground">
              <T>{"Need help?"}</T>
            </p>
            <p>
              <T>{"Email"}</T>{" "}
              <a
                href={`mailto:${BRAND.emails.info}`}
                className="font-medium text-foreground underline-offset-4 hover:underline"
              >
                <T>{BRAND.emails.info}</T>
              </a>{" "}
              <T>{"— typically reply in under an hour."}</T>
            </p>
          </div>
        </aside>

        {/* At least a screen tall, so the footer rests at the bottom on short pages
            and follows the content on long ones. */}
        <main className="flex min-h-[calc(100dvh-7rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] min-w-0 flex-1 flex-col">
          {/* The menu button (below desktop width) beside the title; search on the right. */}
          <div className="mb-8 flex items-start justify-between gap-4">
            <div className="flex min-w-0 items-start gap-3">
              <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                <SheetTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    className="mt-0.5 shrink-0 lg:hidden"
                    aria-label={t("Open menu")}
                  >
                    <Menu className="h-5 w-5" />
                  </Button>
                </SheetTrigger>
                <SheetContent
                  side="left"
                  className="w-[80%] max-w-xs overflow-y-auto p-0"
                  // Don't focus the search box on open: on phones that pops up the keyboard.
                  onOpenAutoFocus={(event) => event.preventDefault()}
                >
                  <SheetHeader className="border-b border-border p-5 text-left">
                    <SheetTitle asChild>
                      <Logo href={homeHref} />
                    </SheetTitle>
                  </SheetHeader>
                  <div className="px-3 py-4">
                    {/* Whose menu this is, then search (header search from tablet width up), then links. */}
                    <div className="mb-3 px-3 text-xs font-semibold uppercase tracking-widest text-foreground">
                      {t(roleName)}
                    </div>
                    <SearchBar className="mb-3 max-w-none md:hidden" />
                    {navList(() => setMobileOpen(false), "mobile")}
                    {/* Below 1024px the top bar's links live here (one menu button). */}
                    <div className="flex flex-col gap-1 pt-3 lg:hidden">
                      <p className="px-3 pb-0.5 text-[11px] font-medium uppercase tracking-widest text-muted-foreground">
                        {t("Custodian Homes")}
                      </p>
                      {publicLinks.map((link) => {
                        const active = pathname === link.href;
                        const Icon = link.icon;
                        return (
                          <Link
                            key={link.href}
                            href={link.href}
                            onClick={() => setMobileOpen(false)}
                            aria-current={active ? "page" : undefined}
                            className={cn(
                              "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all",
                              active
                                ? "bg-primary text-primary-foreground shadow-soft"
                                : "text-muted-foreground hover:bg-muted hover:text-foreground",
                            )}
                          >
                            {Icon ? <Icon className="h-4 w-4" aria-hidden="true" /> : null}
                            {t(link.label)}
                          </Link>
                        );
                      })}
                    </div>
                    <div className="mt-4 flex items-center justify-between border-t border-border px-3 pt-4 text-sm text-muted-foreground sm:hidden">
                      <span>{t("Light or dark")}</span>
                      <ThemeToggle />
                    </div>
                  </div>
                </SheetContent>
              </Sheet>
              <div className="min-w-0">
                <h1 className="break-words font-display text-2xl font-semibold tracking-tight sm:text-3xl md:text-4xl">
                  {t(title)}
                </h1>
                {subtitle && <p className="mt-1 text-muted-foreground">{t(subtitle)}</p>}
              </div>
            </div>
            <SearchBar className="hidden shrink-0 md:block" />
          </div>
          <div className="flex-1">{children}</div>
          <FooterBar className="mt-12 border-t border-border pt-6" />
        </main>
      </div>
    </div>
  );
};
