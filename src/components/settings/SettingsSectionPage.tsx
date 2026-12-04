"use client";

import { Suspense } from "react";
import { InstallAppSettings } from "@/components/settings/InstallAppSettings";
import { InvoiceDetailsSettings } from "@/components/settings/InvoiceDetailsSettings";
import {
  LanguageSection,
  NotificationsSection,
  PaymentsSection,
  ProfileSection,
  SecuritySection,
  TeamSection,
} from "@/components/settings/SettingsSections";
import { SettingsSectionShell } from "@/components/settings/SettingsShell";
import {
  findSection,
  type SettingsRole,
  type SettingsSectionKey,
} from "@/components/settings/settings-config";
import { VerificationSettings } from "@/components/settings/VerificationSettings";

function Body({ role, section }: { role: SettingsRole; section: SettingsSectionKey }) {
  switch (section) {
    case "profile":
      return (
        <Suspense>
          <ProfileSection />
        </Suspense>
      );
    case "security":
      return <SecuritySection />;
    case "notifications":
      return <NotificationsSection role={role} />;
    case "language":
      return <LanguageSection />;
    case "payments":
      return <PaymentsSection />;
    case "team":
      return <TeamSection />;
    case "verification":
      return <VerificationSettings />;
    case "app":
      return <InstallAppSettings />;
    case "invoice":
      return <InvoiceDetailsSettings />;
    default:
      return null;
  }
}

/** A settings sub-page; the route has already checked that the section exists for the role. */
export function SettingsSectionPage({
  account: role,
  section,
}: {
  account: SettingsRole;
  section: SettingsSectionKey;
}) {
  const meta = findSection(role, section);
  if (!meta) return null;
  return (
    <SettingsSectionShell
      role={role}
      section={section}
      title={meta.title}
      description={meta.description}
    >
      <Body role={role} section={section} />
    </SettingsSectionShell>
  );
}
