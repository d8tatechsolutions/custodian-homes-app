import { notFound, redirect } from "next/navigation";
import { SettingsSectionPage } from "@/components/settings/SettingsSectionPage";
import { findSection, movedSectionHref } from "@/components/settings/settings-config";

export default async function SettingsSection({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;
  const moved = movedSectionHref("member", section);
  if (moved) redirect(moved);
  const meta = findSection("member", section);
  if (!meta) notFound();
  return <SettingsSectionPage account="member" section={meta.key} />;
}
