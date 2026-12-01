"use client";

import { Menu } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { LanguageToggle } from "@/components/i18n/LanguageToggle";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { Logo } from "./Logo";

interface NavItem {
  href: string;
  label: string;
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

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="md:hidden" aria-label={t("Open menu")}>
          <Menu className="h-5 w-5" />
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="w-[88%] max-w-sm p-0">
        <SheetHeader className="border-b border-border p-6 text-left">
          <SheetTitle asChild>
            <Logo />
          </SheetTitle>
        </SheetHeader>
        <nav className="flex flex-col gap-1 p-4">
          {links
            .filter((l) => !dashboardHref || l.href !== dashboardHref)
            .map((l) => {
              const active = pathname === l.href;
              return (
                <Link
                  key={l.href}
                  href={l.href}
                  onClick={() => setOpen(false)}
                  className={cn(
                    "rounded-xl px-4 py-3 text-base font-medium transition-colors",
                    active
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  {t(l.label)}
                </Link>
              );
            })}
        </nav>
        <div className="mt-4 space-y-4 border-t border-border p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm text-muted-foreground">{t("Language")}</span>
            <LanguageToggle />
          </div>
          <Button asChild className="w-full rounded-full" onClick={() => setOpen(false)}>
            <Link href={dashboardHref ?? "/auth"}>
              {t(dashboardHref ? "Go to dashboard" : "Sign in")}
            </Link>
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
};
