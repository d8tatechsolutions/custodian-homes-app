import { notFound, redirect } from "next/navigation";
import { SettingsSectionPage } from "@/components/settings/SettingsSectionPage";
import { findSection, movedSectionHref } from "@/components/settings/settings-config";

export default async function SettingsSection({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;
  const moved = movedSectionHref("caretaker", section);
  if (moved) redirect(moved);
  const meta = findSection("caretaker", section);
  if (!meta) notFound();
  return <SettingsSectionPage account="caretaker" section={meta.key} />;
}
