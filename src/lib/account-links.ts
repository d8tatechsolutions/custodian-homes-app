import { roleRoute } from "@/lib/role-routes";
import { ROLES, type Role } from "@/lib/roles";

/**
 * Where the shared top bar sends a signed-in person (decision 2026-12-05): one
 * page per thing, so the bar never duplicates a dashboard page.
 */

function asRole(role: string | undefined | null): Role | null {
  return role && (ROLES as readonly string[]).includes(role) ? (role as Role) : null;
}

/** Their dashboard's Overview; an unknown role gets the public home page. */
export function dashboardHrefFor(role: string | undefined | null): string {
  const known = asRole(role);
  return known ? roleRoute[known] : "/";
}

/** Their Settings list. */
export function settingsHrefFor(role: string | undefined | null): string {
  const known = asRole(role);
  return known ? `${roleRoute[known]}/settings` : "/";
}

/**
 * "Saved": tenants and members keep saved homes on their account (Favourites);
 * everyone else, and visitors, keep them on the device (/saved).
 */
export function savedHrefFor(role: string | undefined | null): string {
  const known = asRole(role);
  if (known === "tenant" || known === "member") return `${roleRoute[known]}/favourites`;
  return "/saved";
}
