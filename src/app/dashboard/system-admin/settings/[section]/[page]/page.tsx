import { notFound } from "next/navigation";
import { KycSubPage } from "@/components/settings/kyc/KycSubPage";
import { findKycPage } from "@/components/settings/settings-config";

/** Identity & verification sub-pages: /settings/kyc/<page> (decision 2026-12-05). */
export default async function SettingsSubPage({
  params,
}: {
  params: Promise<{ section: string; page: string }>;
}) {
  const { section, page } = await params;
  if (section !== "kyc") notFound();
  const meta = findKycPage("system-admin", page);
  if (!meta) notFound();
  return <KycSubPage account="system-admin" page={meta.key} />;
}
