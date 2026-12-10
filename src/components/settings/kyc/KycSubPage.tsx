"use client";

import { SettingsSectionShell } from "@/components/settings/SettingsShell";
import { findKycPage, kycHref, type SettingsRole } from "@/components/settings/settings-config";
import { VerificationSettings } from "@/components/settings/VerificationSettings";
import type { KycPageKey } from "@/lib/kyc";
import { IdentityCheckCard } from "./IdentityCheckCard";
import { KycContact, KycIdNumber } from "./KycViews";

function Body({ role, page }: { role: SettingsRole; page: KycPageKey }) {
  switch (page) {
    case "id":
      return (
        <>
          <KycIdNumber role={role} />
          <IdentityCheckCard />
        </>
      );
    case "contact":
      return <KycContact role={role} />;
    case "documents":
      return <VerificationSettings />;
    default:
      return null;
  }
}

/**
 * One Identity & verification page (/settings/kyc/<page>); the route has
 * already checked that the role has it. Settings' side menu keeps Identity &
 * verification marked, and the back link returns to its list.
 */
export function KycSubPage({ account: role, page }: { account: SettingsRole; page: KycPageKey }) {
  const meta = findKycPage(role, page);
  if (!meta) return null;
  return (
    <SettingsSectionShell
      role={role}
      section="kyc"
      title={meta.title}
      description={meta.description}
      back={{ href: kycHref(role), label: "Identity & verification" }}
    >
      <Body role={role} page={page} />
    </SettingsSectionShell>
  );
}
