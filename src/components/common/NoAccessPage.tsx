"use client";

import { LoadError } from "@/components/common/LoadError";
import { DashboardShell } from "@/components/DashboardShell";
import type { DashNavItem } from "@/config/dashboardNav";
import { NO_ACCESS_MESSAGE } from "@/lib/not-assigned";

/**
 * A whole page a caretaker's privileges don't cover: the calm notice, without
 * asking the server for data it would refuse (and so no failed requests).
 */
export function NoAccessPage({
  nav,
  roleName,
  title,
  subtitle,
}: {
  nav: DashNavItem[];
  roleName: string;
  title: string;
  subtitle?: string;
}) {
  return (
    <DashboardShell roleName={roleName} nav={nav} title={title} subtitle={subtitle}>
      <LoadError message={NO_ACCESS_MESSAGE} />
    </DashboardShell>
  );
}

/** True when the signed-in caretaker holds the privilege (other roles always pass). */
export function hasCaretakerPrivilege(
  user: { role?: string; privileges?: string[] } | null | undefined,
  privilege: string,
): boolean {
  if (!user) return false;
  if (user.role !== "caretaker") return true;
  return (user.privileges ?? []).includes(privilege);
}
