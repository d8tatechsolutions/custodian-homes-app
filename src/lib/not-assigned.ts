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

/**
 * A plain "Forbidden" on a list means this account may not use that part of the
 * dashboard (for a caretaker, usually a privilege the owner has not turned on).
 * Pages show a calm notice instead of the bare word; the server still refuses.
 */
export const NO_ACCESS_MESSAGE =
  "Your owner hasn't given you access to this yet. Ask them to turn it on for you.";

export function isNoAccessMessage(message: string | null | undefined): boolean {
  return message === "Forbidden" || message === NO_ACCESS_MESSAGE;
}

/** Either calm notice: not on a property yet, or no access to this section. */
export function isAccessNotice(message: string | null | undefined): boolean {
  return isNotAssignedMessage(message) || isNoAccessMessage(message);
}
