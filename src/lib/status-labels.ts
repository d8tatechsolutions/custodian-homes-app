/**
 * Words shown for property and unit statuses. The stored values stay
 * "available" / "occupied" / "maintenance"; people see Vacant / Occupied /
 * Under maintenance (client decision 2026-11-29).
 */
export const STATUS_LABELS: Record<"available" | "occupied" | "maintenance", string> = {
  available: "Vacant",
  occupied: "Occupied",
  maintenance: "Under maintenance",
};

export function statusLabel(status: string | null | undefined): string {
  if (!status) return "";
  return STATUS_LABELS[status as keyof typeof STATUS_LABELS] ?? status;
}
