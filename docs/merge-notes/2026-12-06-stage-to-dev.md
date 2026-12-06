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

## Not in this release

Other English sentences still built around values in toasts and dialogs (for example
"Task moved to …", role-change confirmations, broker invite messages) are listed for a
separate translation sweep.

## Checks

Typecheck, Biome on changed files, the affected tests (26 files) and `npm run build` pass
locally; CI runs the full suite.
