# Stage → dev, 2026-12-10

The Developer Sales System (CRM), all 6 phases and the extras, approved by the client on
2026-12-10 ("Developer Sales System (CRM): proposal for approval"). It also includes the
launch-country rule (business accounts open in Kenya and Somalia first). The rules the client
chose are in `docs/crm/PLAN.md`; nothing else in rent, invoices or tasks changed.

Release rule (user, 2026-12-10): everything is built on `stage` and goes out in one push,
stage → dev → live, only when every check passes.

## Decisions (client, 2026-12-10)

| Topic | Decision |
| --- | --- |
| Scope | All 6 phases plus extras: stock, holds and bookings, leads and campaigns, client files and documents, money and commission, office and messages, buyers, handover, defects, reports |
| Commission split | One commission per sale: the broker's rate when a broker brought the buyer, otherwise the staff rate. It is shared between the sales agents and at most one broker, and the shares add up to 100% |
| Cancellation fee | A percentage of the price. It is never more than the buyer has paid |
| Identity | Didit identity checks (photo of an ID plus a selfie). Built fully, and off until `DIDIT_API_KEY`, `DIDIT_WORKFLOW_ID` and `DIDIT_WEBHOOK_SECRET` are set |
| Outside services | SMS (Africa's Talking) and Didit stay off until their keys exist. Bulk email goes out from info@ in small batches |
| Launch countries | Owner, Property manager, Developer and Broker sign-up need a +254 or +252 mobile. Everyone else sees "Coming soon" with "Notify me" |

## What changed

- **Who can do what** (`lib/crm/actor`, `lib/crm/permissions`)
  - Developers can do everything in their own projects.
  - Team staff need a sales title (Sales agent, Front desk, Finance). Each title starts with its usual permissions, and the developer can switch any of them per person (Sales team tab).
  - Brokers added to a project see only their own leads and clients. They can hold units only if the project allows it.
  - Every query is scoped to the developer.
- **Screens** at `/dashboard/admin/crm`, `/dashboard/caretaker/crm` and `/dashboard/broker/crm` (one app, `components/crm/CrmApp`). Menu items:
  - "Sales" for developers;
  - "Sales" for staff with a sales title;
  - "Project sales" for brokers.
- **Public pages**
  - `/p/<code>`: project and campaign enquiry links. `?b=` credits a broker, but only a broker on that project.
  - `/office/<code>`: QR check-in at the office.
  - `/identity/done`: where Didit sends people back after a check.
  - `/unsubscribed?developer=1`: the developer opt-out page.
- **Buyers**
  - The Purchases page now has a "buyer code" form. The code is on the offer letter and only works with a matching verified email or the same phone.
  - It also shows the buyer's statement and PDFs, documents, conveyancing, snag sign-off, defects and the service charge.
- **Identity**
  - Settings → Identity & verification → ID number now has an "Identity check" card.
  - System admin → "Identity checks" decides the checks that need a person, for example one document used on two accounts.
- **Daily steps** (`lib/cron/steps.ts`): crm-client-reminders, crm-late-penalties, crm-agreement-flags, crm-lead-alerts, crm-defect-alerts and crm-bulk-messages. All are claimed before they act, and bulk messages are time-budgeted.
- **Privacy Policy** (all 3 languages, dated 2026-12-10) now covers:
  - developers' sales records;
  - Didit as a provider;
  - who sees a developer's leads and buyers;
  - developers' offers, which go only to people who agreed and always carry a stop link.

  Terms are unchanged, but they show the same date because the two share it.
- **Translations:** about 860 new strings in Kiswahili and Somali.

## Security review

- Every new route either:
  - authenticates (`crmRequestActor`, `crmWrite` or `authenticateSession`) and rate-limits writes; or
  - is public on purpose: the enquiry and check-in forms (rate limited, honeypot, only the project's name and location returned), the signed opt-out link, and the Didit webhook.
- The Didit webhook is exempt from the same-origin check by path (`lib/bot-guard`). Each call:
  - is HMAC-checked with a timestamp window;
  - has its body capped at 256 KB;
  - is idempotent.
- Errors go through `crmErrorResponse`, so only our own error messages are shown.
- Searches escape regex. Sheet imports cap size, rows and unzipped size.
- One fix from the review: the Excel reader now escapes the sheet id it reads from the uploaded file before using it in a pattern.
- Buyers read only reservations where `buyerUserId` is their own. Brokers get no pay-in accounts and no booking links.
- `npm audit`: production 0. Two dev-only tool advisories (cross-spawn, minimatch) were fixed with `npm audit fix` (lockfile only).
- Outdated packages were not upgraded in this release (see the list in the release report). Next 16.5, React 19.3 and Mongoose 9.13.4 are in-range updates for a separate release.

## For the project lead (Vercel)

- To switch on Didit, set `DIDIT_API_KEY`, `DIDIT_WORKFLOW_ID` and `DIDIT_WEBHOOK_SECRET`. Point Didit's webhook at `/api/v1/identity/webhook`.
- Until then the identity card stays hidden and staff see that checks are off.

## Checks

Before the push: typecheck, Biome (no errors), the full Vitest suite and `npm run build`,
all run locally.

## Follow-up: 390px check of the signed-in CRM screens (dev 3dca04c)

Test data (accounts `layout-check-*@example.com`, names `TEST - layout check …`, draft
project, never published) was seeded in the shared database. All 41 CRM, buyer, office and
identity pages were crawled at 390px and 1280px for every role. The data was then deleted
and scanned to 0, including the notices it sent.

Fixed:
- Phone lists instead of clipped tables: booking statement, report team results, project unit
  types, commission people. Cashflow now fits phones.
- CRM grids use `grid-cols-1` so wide cards keep to the screen width.
- Buyer code form: the button sits in line with the box.
- Shared phone cards (`DataTable`) wrap long values instead of cutting them off.
- Reports: "New leads" counts every stage, not just the first.
- Unit types are named on screen ("1 bedroom", "{n} bedrooms", "Other"), not as English
  "N bed" text from the server.
- Separate singular strings for counts of one (Kiswahili and Somali included).

Not clicked through: the buyer's collapsed "Papers, receipts and handover" section and the
dialogs.
