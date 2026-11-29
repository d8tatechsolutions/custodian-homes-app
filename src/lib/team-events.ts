/** Fired after an invite or a request answer so team lists and request lists reload. */
export const TEAM_REQUESTS_CHANGED = "team-requests:changed";

export function announceTeamChange(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(TEAM_REQUESTS_CHANGED));
}

/** Calls `onChange` whenever the team changes; returns the unsubscribe function. */
export function onTeamChange(onChange: () => void): () => void {
  window.addEventListener(TEAM_REQUESTS_CHANGED, onChange);
  return () => window.removeEventListener(TEAM_REQUESTS_CHANGED, onChange);
}
