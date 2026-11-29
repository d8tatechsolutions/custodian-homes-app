/**
 * Custodians and caretakers see nothing until an owner assigns them to a
 * property. The server still refuses them (403); this is only the wording, so
 * their pages say why instead of "Forbidden". Safe to import on the client.
 */
export const NOT_ASSIGNED_CODE = "NOT_ASSIGNED";

export const NOT_ASSIGNED_MESSAGE =
  "You haven't been assigned to a property yet. Your owner will add you.";

export function isNotAssignedMessage(message: string | null | undefined): boolean {
  return message === NOT_ASSIGNED_MESSAGE;
}
