"use client";

import { type LucideIcon, Menu } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { Logo } from "./Logo";
import { ThemeToggle } from "./ThemeToggle";

export interface NavItem {
  href: string;
  label: string;
  /** A few words under the label in the phone menu ("Homes to rent"). */
  hint?: string;
  icon?: LucideIcon;
  /** Heading the link sits under in the phone menu; none = at the top. */
  group?: string;
}

/** Groups in menu order, keeping the order links were given in. */
function grouped(links: NavItem[]): { group: string; items: NavItem[] }[] {
  const out: { group: string; items: NavItem[] }[] = [];
  for (const link of links) {
    const group = link.group ?? "";
    const section = out.find((s) => s.group === group);
    if (section) section.items.push(link);
    else out.push({ group, items: [link] });
  }
  return out;
}

export const MobileNav = ({
  links,
  dashboardHref,
}: {
  links: NavItem[];
  /** Set when someone is signed in: the menu offers their dashboard instead of Sign in. */
  dashboardHref?: string;
}) => {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const t = useT();
  const sections = grouped(links.filter((l) => !dashboardHref || l.href !== dashboardHref));

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="md:hidden" aria-label={t("Open menu")}>
          <Menu className="h-5 w-5" />
        </Button>
      </SheetTrigger>
      <SheetContent
        side="right"
        className="flex w-[88%] max-w-sm flex-col gap-0 p-0 pb-[env(safe-area-inset-bottom)]"
      >
        <SheetHeader className="border-b border-border px-6 py-5 text-left">
          <SheetTitle asChild>
            <Logo />
          </SheetTitle>
        </SheetHeader>
        <nav className="flex-1 space-y-5 overflow-y-auto px-4 py-5" aria-label={t("Menu")}>
          {sections.map((section) => (
            <div key={section.group || "top"} className="space-y-1">
              {section.group ? (
                <p className="px-4 pb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground/80">
                  {t(section.group)}
                </p>
              ) : null}
              {section.items.map((l) => {
                const active = pathname === l.href;
                const Icon = l.icon;
                return (
                  <Link
                    key={l.href}
                    href={l.href}
                    onClick={() => setOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex min-h-12 items-center gap-3 rounded-xl px-4 py-2.5 transition-colors",
                      active
                        ? "bg-primary text-primary-foreground"
                        : "text-foreground hover:bg-muted",
                    )}
                  >
                    {Icon ? (
                      <Icon
                        className={cn(
                          "h-5 w-5 shrink-0",
                          active ? "text-primary-foreground" : "text-muted-foreground",
                        )}
                        aria-hidden
                      />
                    ) : null}
                    <span className="min-w-0">
                      <span className="block text-base font-medium leading-tight">
                        {t(l.label)}
                      </span>
                      {l.hint ? (
                        <span
                          className={cn(
                            "block text-xs leading-snug",
                            active ? "text-primary-foreground/80" : "text-muted-foreground",
                          )}
                        >
                          {t(l.hint)}
                        </span>
                      ) : null}
                    </span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="space-y-3 border-t border-border p-4">
          <Button asChild className="w-full rounded-full" onClick={() => setOpen(false)}>
            <Link href={dashboardHref ?? "/auth"}>
              {t(dashboardHref ? "Go to dashboard" : "Sign in")}
            </Link>
          </Button>
          <div className="flex items-center justify-between px-1 text-sm text-muted-foreground">
            <span>{t("Light or dark")}</span>
            <ThemeToggle />
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
};
