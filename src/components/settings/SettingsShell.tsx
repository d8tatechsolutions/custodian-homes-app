"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { DashboardShell } from "@/components/DashboardShell";
import { SupportEmailNote } from "@/components/settings/SupportEmailNote";
import {
  ROLE_DISPLAY,
  SETTINGS_SECTIONS,
  type SettingsRole,
  type SettingsSectionKey,
  sectionHref,
  settingsBase,
} from "@/components/settings/settings-config";
import {
  adminNav,
  brokerNav,
  custodianNav,
  memberNav,
  systemAdminNav,
  tenantNav,
} from "@/config/dashboardNav";
import { useCaretakerNav } from "@/hooks/use-caretaker-nav";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

const STATIC_NAV = {
  admin: adminNav,
  custodian: custodianNav,
  tenant: tenantNav,
  member: memberNav,
  broker: brokerNav,
  "system-admin": systemAdminNav,
};

function useRoleNav(role: SettingsRole) {
  const caretaker = useCaretakerNav();
  return role === "caretaker" ? caretaker : STATIC_NAV[role];
}

/** The list of settings sections (the Settings home, and the side menu on wide screens). */
function SectionList({
  role,
  active,
  compact = false,
}: {
  role: SettingsRole;
  active?: SettingsSectionKey;
  compact?: boolean;
}) {
  const t = useT();
  return (
    <ul className={cn(compact ? "space-y-1" : "divide-y divide-border")}>
      {SETTINGS_SECTIONS[role].map((section) => {
        const Icon = section.icon;
        const current = section.key === active;
        return (
          <li key={section.key}>
            <Link
              href={sectionHref(role, section)}
              aria-current={current ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 transition-colors",
                compact
                  ? "rounded-xl px-3 py-2.5 text-sm font-medium hover:bg-muted"
                  : "px-4 py-4 hover:bg-muted/60 sm:px-5",
                current && "bg-muted text-foreground",
                compact && !current && "text-muted-foreground hover:text-foreground",
              )}
            >
              <span
                className={cn(
                  "flex shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary",
                  compact ? "h-8 w-8" : "h-10 w-10",
                )}
              >
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-foreground">{t(section.title)}</span>
                {!compact && (
                  <span className="block text-sm text-muted-foreground">
                    {t(section.description)}
                  </span>
                )}
              </span>
              {!compact && <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Settings home: every section as a list (phones, tablets and desktops alike). */
export function SettingsIndex({ account: role }: { account: SettingsRole }) {
  const nav = useRoleNav(role);
  const t = useT();
  return (
    <DashboardShell
      roleName={ROLE_DISPLAY[role]}
      nav={nav}
      title={t("Settings")}
      subtitle={t("Your account, sign-in, notifications and language.")}
    >
      <div className="max-w-3xl overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
        <SectionList role={role} />
      </div>
      <div className="max-w-3xl">
        <SupportEmailNote />
      </div>
    </DashboardShell>
  );
}

/**
 * One settings section: a side menu on wide screens, a back link on phones.
 * A sub-page (Identity & verification → ID number) passes its own `back` link.
 */
export function SettingsSectionShell({
  role,
  section,
  title,
  description,
  back,
  children,
}: {
  role: SettingsRole;
  section: SettingsSectionKey;
  title: string;
  description: string;
  back?: { href: string; label: string };
  children: ReactNode;
}) {
  const nav = useRoleNav(role);
  const t = useT();
  return (
    <DashboardShell
      roleName={ROLE_DISPLAY[role]}
      nav={nav}
      title={t(title)}
      subtitle={t(description)}
    >
      {back ? (
        <Link
          href={back.href}
          className="-mt-2 mb-4 inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" /> {t(back.label)}
        </Link>
      ) : (
        <Link
          href={settingsBase(role)}
          className="-mt-2 mb-4 inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground lg:hidden"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" /> {t("Settings")}
        </Link>
      )}
      <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start">
        {/* Below the 4rem top bar, with room above (the dashboard's own sidebar does the same). */}
        <aside
          className="hidden lg:sticky lg:top-[calc(5.5rem+env(safe-area-inset-top))] lg:block"
          aria-label={t("Settings sections")}
        >
          <SectionList role={role} active={section} compact />
        </aside>
        <div className="min-w-0 max-w-3xl space-y-6">{children}</div>
      </div>
    </DashboardShell>
  );
}

/** The card every section's content sits in. */
export function SettingsCard({
  title,
  description,
  children,
}: {
  title?: string;
  description?: string;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <section className="rounded-2xl border border-border bg-card p-5 shadow-soft sm:p-6">
      {title && <h2 className="font-display text-lg font-semibold">{t(title)}</h2>}
      {description && <p className="mt-1 text-sm text-muted-foreground">{t(description)}</p>}
      <div className={cn((title || description) && "mt-5")}>{children}</div>
    </section>
  );
}
