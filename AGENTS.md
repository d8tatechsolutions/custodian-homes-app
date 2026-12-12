<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Working on Custodian Homes

Guidance for developers and coding agents. `CONTRIBUTING.md` is the full team guide; the
latest merge notes live in `docs/merge-notes/`.

## Ground rules

- **Don't change business logic without approval.** Rent, invoices, payments, deposits,
  commissions, permissions and task rules are client decisions. If a fix would change what a
  user can do or what money moves, stop and ask; record the decision in the merge notes.
- **Branches:** work on `stage` → merge to `dev` (deployed test environment) → `main` (real
  data). Never push to `dev` or `main` without the project lead's go-ahead. Commit in small,
  categorized commits (`fix(security): …`, `feat(tasks): …`, `test: …`, `docs: …`); never
  squash a stage → dev merge.
- **Never commit `.env`** or print secrets. The local `.env` database is the dev database; ask
  before writing to it, name any test data `TEST - …`, and delete it afterwards.
- **Vercel and Atlas settings are not code changes.** Anything in the Vercel dashboard or
  Atlas (env vars, firewall, promotion to production, backups) is the project lead's call.
  Exception: `vercel.json` (functions run in `hnd1`, Tokyo, next to the Atlas cluster in AWS
  ap-northeast-1; keep them in the same region).

## Commands

| Task | Command |
| --- | --- |
| Type check | `npm run typecheck` |
| Lint + format check (what CI runs) | `./node_modules/.bin/biome check .` |
| Tests | `npx vitest run` (full suite ≈ 15–35 min) |
| Build | `npm run build` |

CI (`.github/workflows/ci.yml`) runs Biome, typecheck, build and tests on pushes and PRs to
`dev` and `main`. Biome **errors** fail CI; warnings don't.

**On Windows:**
- Run Vitest from PowerShell, not Git Bash. In Git Bash, a `c:` vs `C:` path mismatch loads
  Vitest twice and every file fails with "failed to find the current suite".
- With `core.autocrlf=true`, Biome reports every file as misformatted. To see what CI sees,
  check an LF worktree: `git -c core.autocrlf=false worktree add --detach <dir> stage`.
- Don't run the test suite and a build at the same time; tests time out.

## API route checklist

Every route under `src/app/api` follows the same shape. Use the shared helpers; don't
re-implement them.

1. **Rate limit** writes with `rateLimit(request, …)` (`lib/rate-limit`). The proxy
   (`src/proxy.ts`) also enforces same-origin on API writes, a 1 MB body cap, and a per-IP
   ceiling. Payment callbacks, UploadThing and cron are exempt by path (`lib/bot-guard`).
2. **Authenticate** with `authenticateSession` / `requirePermission` / `resolveDashboardActor`
   (`lib/auth-scope`, `lib/permissions`). These check `isActive` and `tokenVersion`, and take
   the role from the database. Never use the bare `authenticate` in a route: it reads the
   token without checking that the account is still active. Scope every query to what the
   actor may see.
3. **Validate ids** with `isValidObjectId` before any lookup (an invalid id returns 400 or 404,
   never 500).
4. **Phones and emails:** a phone someone enters or changes must pass `isValidMobile`
   (`lib/phone`, libphonenumber mobile rules; `normalizeNewPhone` in `lib/user-identity`).
   `isValidE164` / `normalizeContactPhone` only read numbers already stored (older numbers
   keep working). Emails are trimmed and lowercased before `.email()`, at most 254 characters.
5. **Read bodies** with `readJsonBody(request)` (`app/api/v1/_helpers`) and parse them with
   zod. Values used in Mongo filters must be checked as strings or numbers: Mongoose passes
   objects like `{"$ne": null}` straight through.
6. **Escape user text** before building a regex (see `escapeRegex` in the search route), and cap filter lengths (100
   characters).
7. **Errors:** never return `error.message` from an unknown error. On screens, show a caught
   error's message only through `isUserFacingError(error)` (`lib/public-error`), never
   `error instanceof Error`. Use
   `publicErrorMessage(error, "Generic text", [DomainErrorClass])` (`lib/public-error`), or
   return the message of your own domain error class only.
8. **Audit** sensitive changes with `recordAudit` / `recordInvoiceAudit` / `recordLeaseAudit`
   (`lib/audit-records`). These are best-effort and never throw. Who sees which entry is
   decided in `lib/audit-view`.

## Security rules already in place (keep them)

- Sessions are HS256 JWTs in the `ch-session` cookie (httpOnly, `sameSite: lax`). Verify with
  `JWT_VERIFY_OPTIONS` (`lib/jwt`). A password reset bumps `tokenVersion`, which signs the
  account out everywhere. Read the cookie only through `sessionTokenFromHeader`
  (`lib/session-constants`): it still accepts the old name `keja-token`, which `/api/auth/me`
  swaps for `ch-session`; sign-outs clear both (`clearSessionCookies`). Browser storage uses
  `ch-*` names; the theme boot script copies old `keja-*` values across once.
- Sessions are issued only via `issueSession` (`lib/session`): 7 days idle on the web, 30 in
  the installed app, renewed by `/api/auth/me`. Only an invalid or expired token, a disabled
  account or a changed `tokenVersion` may sign someone out; database errors never do.
- Account alerts (`lib/security-alerts`): new device, wrong passwords, and changes to the
  password, phone, two-step sign-in or payment details send `security:alert`, which is always
  emailed. New devices are told apart by the `ch-device` cookie (hashed in
  `User.knownDevices`). Call `alertAccount` from any new route that changes how someone signs
  in or is paid.
- Write limits are per account when signed in and per IP otherwise (`src/proxy.ts`).
- Email-link tokens are stored hashed (`lib/link-tokens`), and reset links use their own field.
  Sign-up, resend and forgot-password never reveal whether an email is registered. Sign-in
  takes the same time either way.
- Uploads: raster images only (no SVG), with the file extension matching the type, and
  property photos must come from the upload host (`lib/upload-rules`). The image optimizer
  only accepts the hosts in `lib/image-hosts`.
- In-app notification links must pass `isInAppPath` (`lib/in-app-path`).
- Public marketplace responses may use `PUBLIC_EDGE_CACHE` (`lib/edge-cache`). Never use it on
  a response that depends on who is signed in.
- Public property responses select `PUBLIC_PROPERTY_FIELDS` (`lib/public-property`); don't
  write a projection by hand.

## Domain notes

- The `admin` role is shown as **Owner**. A caretaker with `staffTitle: "agent"` is shown as
  **Agent** (`lib/role-labels`).
- Task status moves follow `lib/maintenance/status.ts` (v2) or the existing buttons (v1).
  The drag-and-drop board (`components/tasks/DndTaskBoard`) only applies those rules.
- Teams: inviting an existing account sends a team request (`lib/team-membership`); nothing
  on that account changes until they accept. A person is on one owner's team at a time,
  except agents, who may be on several (decision 2026-12-10, `lib/team-privileges`: each
  owner's switches live on the team place and apply only on that owner's properties; the
  account holds the union, for buttons only). Only team members can be given a property
  (`lib/property-staff`). Use `getTeamOwnerIds` (or `getTeamOwnerId` for the oldest) for
  "whose team is this person on"; caretaker scoping uses `managedOwnerIds` (`$in`), and data
  scoping stays assignment-based. Leaving or
  removal goes through `endTeamPlace` (`lib/team-leave`): it ends all of that owner's
  assignments, moves open tasks by the owner-fallback rule and never deactivates the account.
- Floors: level 0 = Ground floor, negative = Basement N (units BNA), positive = Floor N;
  -0.5 Lower ground, 0.25 Upper ground, 0.5 Mezzanine (`HALF_LEVELS`). Name
  floors and blocks only with `lib/floor-names` (`floorName`, `blockLabel`). Floors are stored
  lowest first. Uses (`PURPOSE_LABELS`): Homes, Shops (`commercial`), Offices, Parking,
  Storage, Other; parking floors hold no units (`structureProblems`).
- Units are made in three places that must agree: create (`lib/units`), structure edits
  (`lib/property-structure`) and the editor preview (`lib/structure-preview`). All three take
  names and details from `lib/floor-units` and layouts from `lib/duplex-layout`. Duplexes span
  2 floors, triplexes 3 (`spanLevels`, `spanFloorIds`); DSQs are included (`hasDsq`) or
  separate units (`dsqOf`); hostel floors let beds (`bedsPerRoom`); a `kind: "houses"` block
  is one ground row of houses. Describe units with `unitKindLabel` (`lib/building`).
- Buildings from the client's sketch (2026-12-12, merge notes): numbering `floor-letters`
  (A1 on Floor 1, B1 on Floor 2), a floor's own code (`unitCode`), a plan per home on a floor
  (`unitPlans`: type, features, kitchen). Homes carry `features`, `kitchen` and `photos`
  (`unitDetailLabels`); home photos go through the listing check (`unitPhotosChanged`).
  A single room starts with "Shared bathroom" and "Shared toilet" (`SHARED_ROOM_FEATURES`,
  set in `floorUnitDetails`), changeable per home. Bathrooms: `baths` is the total and
  `ensuites` the bedrooms with a bathroom inside (master en-suite = 1); homes start with
  1 bathroom. DSQ is mostly for houses; on building floors it opens on request.
  The block duplex switch only fills in where a duplex fits (`lib/duplex-layout`).
- Property types (decision 2026-12-12): each type has a `setup` (`lib/property-types`:
  floors of homes, one house, estate of houses, commercial & mixed) that picks the tools a
  new property opens with; presets in `lib/property-type-presets` only fill in the form and
  new blocks ("preset, can switch"), and Bulk generate starts from them (`bulkStartSpec`;
  per-group home details become `unitPlans` via `detailPlans`). One house = one unit "Main house". Built-in types are
  added insert-only (`ensureSeeded`); never overwrite the admin's renames or switches.
- Rent of a unit: unit → floor → block → type (`Property.layoutRents`) → property price.
  Use `resolveUnitRent` / `unitRentAt` (`lib/amounts`) or `effectiveRent`; never
  `unit.rent ?? property.price`.
- Statuses are stored as `available` / `occupied` / `maintenance` and shown as Vacant /
  Occupied / Under maintenance (`lib/status-labels`).
- "Vacant" counts are **units**: dashboards, reports and cards use `useUnitSummary`
  (`GET /api/v1/units?summary=1`) or `withUnitCounts` (`lib/unit-counts`), never a count of
  properties. A property's own status stays manual.
- Favourites: signed out, the heart saves ids on the device (`lib/device-saves`, page `/saved`).
  When a tenant signs in, `DeviceSavesSync` adds them to the account (add-only) and clears the
  device; other roles keep them on the device.
- An unassigned task on a property with no active caretaker, agent or custodian goes to the
  owner (`ownerFallbackAssignee`). Every task needs a property.
- Tasks & Maintenance v2, broker bids and FX display are behind release flags
  (`lib/feature-flags`). Production currently runs the v1 task screens; broker bids (and the
  Marketplace in menus) are on.
- Brokers only bring clients: they never replace caretakers, agents or custodians. The
  owner's team hosts visits and decides on applications; the broker gets the credit
  (attribution), copies of the visit and application notices, and "Listed by <name>" on the
  unit. One broker per unit: no approval may overlap another broker's (`anotherBrokerCovers`
  in `lib/brokers`, used by grants and bid approvals). Look up a unit's broker only with
  `brokersForUnits` (`lib/unit-broker`).
- Tenants without accounts (`noAccount`): staff add a tenant with just a name; leases,
  invoices and payments work as for anyone (they point at the tenant record). Such a tenant
  occupies `Unit.tenantId` under the record id until they get an account. Link records to an
  account only with `linkTenantRecords` (`lib/tenant-account`), which also moves the unit
  over; "Invite" (`/api/v1/tenants/[id]/invite`) uses the normal email/phone account steps.
- The Marketplace is for buying, Find a Home for renting. `/marketplace` lists owners' homes
  for sale (`SaleListing`) and brokers' sale listings via `/api/v1/marketplace/sales`; brokers'
  rental listings show on Find a Home. Owners' rental listings keep their `/marketplace/<id>`
  links (broker share links still credit the broker) but are not listed on the Marketplace.
- Homes for sale (`lib/sales`, `lib/sale-requests`, owner page `/dashboard/admin/sales`): an
  owner sells a property (whole) or a unit they own; one open listing per home; publishing
  runs the automatic listing check (60 days, renewable; edits send it back). Selling never touches
  the rental side. One broker per sale listing (appointed only while `broker.userId` is empty),
  on a percentage of the final price. When the owner marks it sold to the broker's buyer a
  `SaleCommission` is recorded (rate × final price): owed → paid (owner) → confirmed (broker);
  disputes are settled by the system admin. Nothing is paid through the platform, and sale
  commission never goes through `CommissionAccrual` (that is rent only).
- Automatic listing check (`lib/listing-check`, client decision 2026-12-03) replaces manual
  approval for homes for sale, brokers' own listings and owners publishing on Find a Home
  (`lib/property-publish`). Nothing found → live at once (`reviewedByUserId: "auto-check"`);
  anything found, or anything it cannot check, waits for the system admin. It uses platform
  data only: text and name rules (`rules.ts`), photo fingerprints (`lib/listing-fingerprint`)
  and same-home matching. A rejection or take-down sets a hold, so the next submission goes to
  a person. Listers see only the findings they can fix (`listerView`); matches stay in
  `ListingCheck`. Never put a listing live when the check errors.
- Broker permission checks must carry the property's owner (`brokerScopeResource` in
  `lib/brokers`), or the policy's owner rule never matches. Commission is rate × rent: a
  first-month or percentage agreement needs a rate above 0.
- Broker agreements and authorizations are listed through `lib/broker-view-scope` (brokers:
  own; owners: their properties; system admin: all; others: 403).
- Emails shown to users use `BRAND.emails.info`. Contact-form messages go to
  `BRAND.emails.support` (`lib/brand`).

- Passwords: a new password without the current one is accepted only for 30 minutes after an
  invited account opens its own email link (`passwordSetupUntil`, never after `passwordSetAt`
  is set). Everyone else changes it at `/api/auth/security` (current password required; ends
  every other session). Never add another route that sets `passwordHash` without these checks.
- Notification switches (`lib/notification-preferences`): in-app always; email unless off;
  the role's alerts switch (`moderationReminders`) gates that role's alert emails; SMS
  (`lib/sms`, Africa's Talking, off until `AT_USERNAME`/`AT_API_KEY` are set) only for the
  urgent types; marketing email (`lib/marketing-digest`) only with the switch on and always
  with the signed unsubscribe link. All of it goes through `notifyUser`.
- Languages: English, Kiswahili and Somali (`LANGUAGES`). Dashboards, dialogs and toasts are
  translated too. Shared helpers that build
  words take an optional `t` (`floorName`, `unitKindLabel`, `relativeTime`); emails take one
  through `emailT(language)`, and `notifyUser` calls give a `localize(t)` with the same title,
  body and email so the recipient gets their language. Put values in `{placeholders}`, never
  split a sentence around a value.
- Dictionaries: English text is the key (`lib/i18n`; `lib/i18n/sw.ts` and `lib/i18n/so.ts`,
  which must hold the same keys — a test checks). Add every new string to both. Client code
  uses `useT()`, server components `<T>…</T>`; missing keys show English. The language lives
  in the `ch-lang` cookie and the account's settings. Dates: `formatDate` follows the screen's
  language; elsewhere use `formatDateIn(language, …)` (`lib/i18n/dates`; browsers have no Somali
  date names). Never build a sentence or plural around a value; use `{placeholders}`.
  Terms and Privacy are data in `lib/legal` (all three languages; English prevails); keep the
  Privacy Policy in step with what the code collects and who it shares data with.
- Visits (`lib/visits`, `lib/visit-service`): only signed-in tenants book; 30-minute slots in
  the property's visiting hours (EAT, on the hour or half hour, default Mon–Sat 09:00–17:00);
  confirmed at once; host = caretaker/agent, else custodian, else owner; 1 upcoming per unit,
  3 in total, 2 hours to 30 days ahead. Double booking is refused by unique indexes on
  `Visit` (host, unit, tenant × start time), not only by code — keep them. A successful visit
  can reserve the unit for 7 days (`reservedUntil`): public lists use `notReservedFilter()`.

- Developer sales system (CRM, decision 2026-12-10; rules in `docs/crm/PLAN.md`): one app,
  `components/crm/CrmApp`, at `/dashboard/{admin,caretaker,broker}/crm`. Every route resolves
  the actor with `crmRequestActor` / `crmWrite` (`lib/crm/api`, `lib/crm/actor`):
  - developer: everything;
  - staff: a caretaker with a sales title and the permissions in `lib/crm/permissions`;
  - broker: on the project, with `?developer=` when they sell for several developers.
  Scope every query to `actor.developerId`. Brokers see only their own leads and clients
  (`leadScope`, `clientScope`). Check permissions with `requireCan` / `requireDeveloper` /
  `seesMoney`. Money, discounts, cancellations and payouts go through approvals
  (`lib/crm/approvals`), which only the developer decides. Buyers see only
  reservations with their own `buyerUserId` (buyer code: `claimPurchase`). Screens import
  server modules only as types; the pure `*-rules.ts`, `permissions` and `document-rules`
  files are safe to import as values.
- Identity checks (Didit, `lib/identity`): off until `DIDIT_*` keys are set. Keep only the
  result, document type and country, `last4` and the keyed `documentHash`; never the number
  or images. The webhook must stay HMAC-checked with a timestamp window.
- Country: `userCountry` (`lib/user-country`) takes the checked ID's country, else the
  phone's. The connecting country is kept only to show reviewers a mismatch.
- Copied photos (`lib/listing-fingerprint`): matches survive crops, flips, filters and
  borders, through an index, so cost does not grow with the number of photos.
- Roles (decisions 2026-12-03): sign-up is Owner, Property manager, Developer or Member
  (`SIGNUP_CHOICES`, `lib/roles`); managers and developers are role `admin` with
  `accountType`. Tenants and staff are invite-only. A member becomes a tenant with a tenancy
  (`lib/account-role`). Owner accounts are verified before listings go public
  (`lib/verification`). Managers act through `ManagerAppointment` (`lib/manager-appointments`).
- Money rules (client answers 2026-12-03, all in the merge notes of 2026-12-04): payments go
  through the ledger (`lib/invoice-payments`: one row and receipt per payment, credit,
  reversals); each property's billing terms live in `lib/property-billing` (due day, part
  months, deposit, notices, late fee, water rate). Rent invoices are made by
  `lib/invoice-run` (`generateInvoices`, also the daily automatic run), billed per month
  with `rentForPeriod` (`lib/rent-period`) and per cycle (`lib/billing-cycle`). Extra
  invoice lines (late fee, water) are in `amountDue`; `broughtForward` is shown only.
  PDFs: `lib/invoice-documents`; emails: `lib/document-emails` (queue, claimed once).
- Currencies (client decisions 2026-12-11; `lib/currency`): amounts are major units, and a
  missing `currency` is KES (`currencyOf`). Print with `formatMoney(amount, currency)`; wrap a
  translated text that says KES in `inCurrency`. Never add amounts in different currencies:
  use `sumByCurrency` / `formatTotals`. A new bill takes `billingCurrency`
  (`lib/billing-currency`); rates come from `getRates` (`lib/fx-rates`), and a null rate means
  don't convert. Charging in another currency goes through `lib/payments/checkout-fx`, whose
  rate is frozen on the payment. Switching a property is `changePropertyCurrency` (one
  transaction). `PriceHint` shows a visitor's own currency and is display only.
- Property managers' monthly statements: `lib/owner-reports` (cron step `owner-reports`, once
  per owner and month). Developers' forecast: `forecastFrom` (`lib/crm/reports`), from
  instalments already agreed, never a guess.
- Every daily job is a step in `lib/cron/steps.ts`: idempotent, claimed in the database
  before acting, and time-budgeted when it can be large.
- Two-step sign-in (`lib/two-factor`, `lib/totp`): `User.twoFactor` is `select: false`;
  read it only with `"+twoFactor"`. Sign-in issues a session only after the code when it is
  on. It is optional for every role (`TWO_FACTOR_REQUIRED_ROLES` is empty, decision
  2026-12-04). Never return the secret or recovery codes again.
- Notices: `notifyUser` with the `"email"` channel and no `email` content sends a plain
  email built from the title and body; pass `attachments` for PDFs.
- Identity & verification (KYC, decision 2026-12-05; `lib/kyc`, `lib/kyc-service`, Settings →
  Identity & verification): ID number, Email and mobile, Documents (owner accounts) and
  Business (brokers: a link to `/dashboard/broker/profile`). Sign-up and Profile no longer
  ask for the ID number; it changes only through `PUT /api/v1/users/me/kyc` (own record,
  encrypted, audited). It is optional except for role `admin` and brokers, who need it to be
  verified (an owner can't send verification without it). Once checked (owner account
  pending or verified, broker verified) it is read-only. `/api/auth/me` and
  `/api/v1/users/me` never return it. Mobile numbers show as not confirmed (no SMS codes
  yet); `User.emailVerifiedAt` records when the email was confirmed.

## UI conventions

- Build from `src/components/ui` (shadcn/Radix) and the shared shells (`DashboardShell`). Every
  page must work at 390px width with no sideways scroll.
- Dialogs and sheets scroll within the screen height, and dropdown lists never run past the
  screen edge (`components/ui/select`).
- Top bar (decision 2026-12-05): `SiteHeader` is on every page, public and dashboard
  (`<SiteHeader inDashboard />` in `DashboardShell`): Home, Find a Home, Marketplace (behind
  its flag), Saved and Pricing, then, signed in, the bell and `AccountMenu` (Dashboard,
  Settings, Sign out; inside a dashboard no Dashboard, as the menu's Overview opens that page,
  decision 2026-12-12). Per-role links come from `lib/account-links`: Saved opens the
  account's Favourites for tenants and members, `/saved` (this device) for everyone else.
  Don't repeat these links in a dashboard menu; below 1024px they move into one menu, once
  (public pages: the `MobileNav` button; dashboards: the account menu, decision 2026-12-06).
  Signed out, the orange "Find a Home" button beside "Sign in" shows only from 640px to
  1023px; from 1024px the bar's own link is enough (decision 2026-12-06).
- Menus: groups always show in the order set in `dashboardNav` (`NAV_GROUPS`); give each link
  a group, never rely on list position. Dashboard menus hold only `/dashboard/...` pages (no
  Browse group since 2026-12-05) and never Settings, which opens from the account menu
  (decision 2026-12-06). The footer bar (`FooterBar`: © + language switch) is on every page.
- Dashboard pages are added to `src/config/dashboardNav.ts` and guarded by
  `lib/role-routes.ts`. The server still enforces access on every API call.
- Toasts: use `sonner` (`toast.success` / `toast.error`); it is the only toaster mounted.
  `hooks/use-toast` is a thin wrapper over it for older call sites.
- Money in stat cards: pass the full formatted amount; `StatCard` sizes it to fit. Never
  abbreviate amounts.
- Show list errors with `components/common/LoadError`: it turns the server's "not assigned
  yet" answer (`lib/not-assigned`) into a calm notice for staff with no property, and a plain
  "Forbidden" into "No access yet". Don't request what a caretaker's privileges don't allow:
  hooks take `{ enabled }`, and pages hide buttons the person can't use.
- Settings: every role has `/dashboard/<role>/settings` (a list) and
  `/dashboard/<role>/settings/<section>` sub-pages, defined once in
  `components/settings/settings-config`. Add a section there, not a new page. A section may
  have its own pages at `/settings/<section>/<page>` (today only Identity & verification,
  `KYC_PAGES`); old addresses that moved redirect through `movedSectionHref`.
- Buttons space icon and text with the button's own gap (`[&>svg]:mx-0` in
  `components/ui/button`); don't add `mr-*`/`ml-*` to an icon inside a button.
- Caretaker privileges: all 12 in `CARETAKER_PRIVILEGES` are switchable on the Team page.
- No sample data on real screens: `src/data` is for types and tests, not for what users see.
- Phones: use `dvh` heights and `env(safe-area-inset-*)` padding on anything fixed or sticky.
- The installable app is for phones and tablets only (`components/pwa`). The service worker
  (`public/sw.js`) must never cache pages or API responses; bump its `VERSION` when its
  caching changes.
- Mount heavy dialogs only once opened (`hooks/use-opened-once`).
