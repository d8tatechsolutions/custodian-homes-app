/**
 * What follows a booking event, wherever it came from (team booking, a member's
 * reservation confirmed by the developer, a payment, the signed agreement).
 * Each hook is best-effort: callers catch and log, and the event itself stands.
 */

export async function onBooked(reservationId: string): Promise<void> {
  const { leadBooked } = await import("@/lib/crm/leads");
  await leadBooked(reservationId);
  const { earnCommissions } = await import("@/lib/crm/commission");
  await earnCommissions(reservationId);
}

export async function onPayment(reservationId: string): Promise<void> {
  const { earnCommissions } = await import("@/lib/crm/commission");
  await earnCommissions(reservationId);
}

export async function onSold(reservationId: string): Promise<void> {
  const { leadWon } = await import("@/lib/crm/leads");
  await leadWon(reservationId);
  const { earnCommissions } = await import("@/lib/crm/commission");
  await earnCommissions(reservationId);
}

export async function onSplitsSet(reservationId: string): Promise<void> {
  const { earnCommissions } = await import("@/lib/crm/commission");
  await earnCommissions(reservationId);
}

export async function onCancelled(reservationId: string): Promise<void> {
  const { leadReopened } = await import("@/lib/crm/leads");
  await leadReopened(reservationId);
  const { flagClawback } = await import("@/lib/crm/commission");
  await flagClawback(reservationId);
}
