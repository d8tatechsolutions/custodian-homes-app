# Stage → dev, 2026-12-06

Bug fixes from the client's screenshots of the live caretaker dashboard (phone, Somali and
desktop). No business logic changed.

## Decisions (client, 2026-12-06)

| Topic | Decision |
| --- | --- |
| Settings | Removed from every dashboard menu (left side). It opens from the account menu (the round letter button) only. |
| Site links on phones | Home, Find a Home, Marketplace, Saved and Pricing move from the bottom of the dashboard's phone menu into the account menu (below 1024px). The dashboard menu holds only dashboard pages. Public pages keep their own menu button. |
| Dashboard / Overview | Both stay: Dashboard in the account menu is the way back from public pages. |

## What changed

- `config/dashboardNav`: no `/settings` entry in any role's menu; a test checks every menu.
- `components/AccountMenu`: optional `siteLinks`, shown in a `lg:hidden` block; `SiteHeader`
  passes them only inside dashboards.
- `components/DashboardShell`: the phone sheet no longer lists the site's links.
- Dashboard card hints built around numbers now use placeholders and are translated (sw, so):
  "of {total} units", "{occupied} of {total} units occupied · {vacant} vacant",
  "{count} under maintenance", "{count} occupied", "{count} pending maintenance",
  "{count} still open", "Avg. response {hours}h". Owner, caretaker, custodian, system admin
  and tenant dashboards, Portfolio and Reports.
- Somali keeps "dashboard" as a loanword (used the same way across the dictionary).

## Second release: toasts and dialogs translated

- Every toast, confirm() and dialog text now goes through `t()` (about 60 files). Sentences
  that were built around a value ("Task moved to …", "Delete <name>?", "Vacate <unit> for
  <name>?", role changes, broker invites, payments, invoices) are now one sentence with
  `{placeholders}`; statuses inside them use the translated label.
- Fallback error texts shown in toasts (`isUserFacingError(err) ? err.message : "…"`) are
  translated too.
- About 210 new strings in Kiswahili and Somali. English wording is unchanged except: unit
  listing toasts now say "Listing published / paused / withdrawn", and the property status
  toast says "Status changed to <status>".
- Not changed: server error messages (still English), and `describeTerms` in broker bids.

## Third release: no repeated Find a Home

Signed out on a computer, the top bar showed "Find a Home" twice (the link and the orange
button beside Sign in). Decision 2026-12-06: the button is hidden from 1024px, where the link
shows; tablets (640–1023px) keep the button, phones are unchanged. Test: `SiteHeader.test.tsx`.

## Checks

Second release: typecheck, Biome, the 121 related test files (two English wording slips
fixed) and `npm run build` pass locally.


Typecheck, Biome on changed files, the affected tests (26 files) and `npm run build` pass
locally; CI runs the full suite.
