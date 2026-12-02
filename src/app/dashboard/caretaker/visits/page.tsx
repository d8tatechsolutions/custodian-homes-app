"use client";

import { DashboardShell } from "@/components/DashboardShell";
import { VisitsView } from "@/components/visits/VisitsView";
import { useCaretakerNav } from "@/hooks/use-caretaker-nav";

export default function CaretakerVisitsPage() {
  const nav = useCaretakerNav();
  return (
    <DashboardShell
      roleName="Caretaker"
      nav={nav}
      title="Visits"
      subtitle="The visits you host: who is coming, and how it went."
    >
      <VisitsView mode="staff" />
    </DashboardShell>
  );
}
