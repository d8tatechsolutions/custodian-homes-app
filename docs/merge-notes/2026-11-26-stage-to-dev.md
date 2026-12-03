# Merging `stage` → `dev` (2026-11-26)

`dev` has only moved by merge commits of `stage` (PR #6, then `e46733f`), so merging
`stage` again has no conflicts. Merge it as is (merge commit or fast-forward; please don't
squash, the commits are grouped by area so they're easy to review and revert).

## Before you merge

- `npm ci && npm run typecheck && npm run lint && npx vitest run && npm run build` must be green.
  It was green on `stage` at the time of writing.
- **No migrations.** Every schema change is a new collection or an optional field with a
  default. New indexes build on first use.

## What turns on when

Everything new is behind release flags, which are **off unless set**:

| Flag | Covers |
|---|---|
| `TASKS_V2_ENABLED` | Tasks & Maintenance hub, auto-task from complaints, recurring jobs, task reminders and notices |
| `BROKER_BIDS_ENABLED` | Broker requests to list, add-broker (emails the invite), brokers' own listings, duplicate-photo flags, custodian "Broker requests" page |
| `FX_DISPLAY_ENABLED` | "≈ $" USD hints next to KES amounts |

On Vercel they are `true` for **Preview** and `false` for **Production**.

Things that are **not** behind a flag (they're safe as they are):
- **Labels:** "Owner" for admin accounts, "Service providers" for vendors, "Agent" for
  caretakers marked as managing agents. These change wording only; role keys are unchanged.
- **Security:**
  - Bot/crawler blocking in `src/proxy.ts`.
  - `robots.txt` rules and `X-Robots-Tag: noindex` on dashboard, API and auth pages.
  - Database-backed rate limits.
  - Brokers' payout data and national ID are no longer returned to owners.
  - `caretakerIds` are no longer returned by the public property list.
  - Bid offers no longer include internal account ids.
  - Recipient addresses in email-failure logs are masked (`j***@e***.com`), including
    addresses inside SMTP error replies (`lib/mask-email.ts`).
  - Listing create/update:
    - A malformed id is a 400 (was a 500).
    - A bad JSON body is a 400.
    - Listing photos must be files uploaded through the app, so public pages never load
      outside image links.
- **Same-origin check (`checkSameOrigin` in `lib/rate-limit.ts`):**
  - It now also accepts the address the request was served on.
  - Before, it compared only with `NEXT_PUBLIC_APP_URL`, which is set for Production only. So
    every protected write failed with "Invalid origin" on Vercel Previews, and on the bare
    domain without `www`.
  - Cross-site requests are still refused.
- **Dependencies:**
  - `next` 16.3.8 → 16.4.6 (critical and high advisories, same major version).
  - `overrides.effect = 3.22.4`. UploadThing uses this package. This fixes its high advisories
    within effect 3.x, which UploadThing's own version range allows.
- **Daily job:** `vercel.json` schedules `GET /api/v1/cron/daily` at 03:00 UTC, protected by
  `CRON_SECRET`. Its steps: FX refresh, recurring tasks, task reminders, bid expiry and listing
  expiry. Steps for a feature skip themselves while that feature's flag is off.

## Your files this touches

Changes are additive wherever possible. The main ones:

- **`models/Notification.ts`, `types/notifications.ts`, `NotificationsList.tsx`:** 8 new
  notification types (`task:*`, `broker:*`, `listing:flagged`) and their labels.
- **`lib/email.ts`:**
  - The welcome email shows display role names ("Owner").
  - Invite copy for brokers.
  - No change to sending.
- **`models/User.ts`:** optional `staffTitle` (`"" | "agent"`). It's returned by
  `/api/auth/me` and the caretakers list.
- **`CaretakerPrivilegesTable.tsx`:** an optional "Managing agent" switch (`canSetAgent`
  prop). Only the owner and system-admin pages pass it.
- **`UserRoleManager.tsx`:** role names shown via `lib/role-labels.ts`, including in the
  confirmation dialog.
- **`config/dashboardNav.ts`:** flagged nav items only (`releaseFlag`).
- **`BrokerDashboard.tsx`:**
  - Flagged tabs.
  - Notification links can open a tab via `?tab=`.
- **Admin pages:** `roleName="Owner"`.
- **`proxy.ts`:** bot guard added before your existing logic.

## Fixed in your code (on stage, with tests)

- **Server logs:** these wrote full recipient addresses to the logs. They are masked now:
  - `logEmailSendFailure` and the "SMTP not configured" warning in `lib/email.ts`.
  - The invite-failure logs in the admin users, caretakers, custodians and tenants routes.
- **`api/v1/listings/[id]` and `api/v1/listings`:** id, body and photo validation (see above).
- **`checkSameOrigin`:** Preview and bare-domain writes (see above).
- **Sign-up and email verification:**
  - Tested end to end on the live site: sign-up, email in the inbox, link, dashboard, sign-in.
  - SMTP on Vercel works. The fixes below are for the dead ends users could hit. The account
    and verification rules are unchanged, including the 24-hour expiry and rate limits.
  - **`auth/verify/page.tsx`:**
    - The page could show "Verification failed" even though the account had just been
      confirmed. This happened because the verify request ran twice and the link only works
      once: always under dev StrictMode, and in production on a double load.
    - All runs for the same token now share one request (`verifyOnce`).
  - **`api/auth` sign-in:**
    - The password is now checked before the verified check.
    - An unverified account gets `403 { code: "EMAIL_NOT_VERIFIED", email }`, so a wrong
      password never reveals that an account is unconfirmed.
  - **`api/auth` sign-up:**
    - Signing up again with an unconfirmed email gets `409 { code: "EMAIL_NOT_VERIFIED" }`.
      Before, it said "Email already registered" with no way forward.
    - A phone number already used by another account was a 500 (Mongo E11000 on the unique
      `phone` index). It is now a 409 with a clear message.
    - Validation errors return the first field's message instead of "Invalid input".
  - **`auth/page.tsx` and `hooks/use-auth.tsx`:**
    - On `EMAIL_NOT_VERIFIED`, the form shows the "check your inbox" panel with a "Send a new
      verification link" button, instead of an error toast.
    - `use-auth` throws `AuthError` (with `code` and `email`).
    - The national ID check on the form now matches the server: letters and numbers only,
      4–32 characters.
  - Tests are in `api/auth/route.test.ts` ("new users who have not confirmed their email") and
    `auth/verify/page.test.tsx` (including a StrictMode case).

## Security and stability audit (2026-11-27)

Whole-system pass: every API route, the auth flow, payments, uploads, config and dependencies,
plus every page rendered at phone (390px) and desktop (1280px) width for each role.
Decisions marked *(client)* were approved by the client before the change.

- **Account takeover (critical), `api/auth`:**
  - `verify-email` and `reset-password` passed `token` from the body straight into
    `User.findOne`. A body like `{"token": {"$ne": null}}` matched any account with a pending
    link: it could verify and sign in as that account, or set its password.
  - Both now accept text tokens only (`isLinkToken`). The new password must be text too (an
    array used to crash bcrypt with a 500).
  - Tests are under "link tokens must be text".
- **Password reset signs out everywhere** *(client)*: a reset bumps `tokenVersion`.
- **Revoked sessions kept working:**
  - 50+ routes used the bare `authenticate()`, which reads the cookie only. After a
    deactivation, role change or "sign out everywhere", the old token still worked there until
    it expired, including admin commission payouts (pay/fail), broker verification, contact
    messages, assignments, broker agreements, listings and uploads.
  - They now use `authenticateSession()` (`lib/auth-scope.ts`), the same active-account and
    `tokenVersion` check as `requirePermission`.
  - It uses the per-request context cache, so a route that also calls `requirePermission`
    makes no extra query.
  - Route tests stub it to token-only. The real check is tested in `lib/auth-scope.test.ts`.
- **Cross-site writes:**
  - `proxy.ts` now runs `checkSameOrigin` on every `POST/PUT/PATCH/DELETE` to `/api/*`.
  - 46 write routes had no origin check and relied only on the `SameSite=Lax` cookie.
  - Payment callbacks, UploadThing and cron are exempt by path (`isMachinePath`, shared with
    the bot guard). Server-to-server calls send no browser origin headers anyway.
- **Malformed input:**
  - 24 routes called `request.json()` without a catch, so bad JSON was a 500. They now use
    `readJsonBody`, and their existing schema returns a 400.
  - 11 `[id]` routes lacked an id check, so a malformed id was a 500 or leaked
    "Cast to ObjectId failed". They now return 400 `Invalid id`.
  - The public `marketplace/listings/[id]` returns 404 for a value that is neither a share code
    nor an id.
- **Listings create/update (`lib/listing-input.ts`):**
  - Field types now follow the model's own rules.
  - Updates skip model validation, so rent could be set to 0 or negative and an invalid
    visibility saved. Both are refused now.
  - `propertyId`/`unitId` must be ids, not query objects. `reason` is text only.
- **Rate limiter** *(client)*:
  - The general limiter shared one per-IP counter across 58 routes with different limits.
  - Each route now has its own counter (`routeBucket`: method + path, ids collapsed). The
    limits themselves are unchanged.
- **Image optimizer** *(client)*:
  - `images.remotePatterns` allowed any host, so anyone could use the project's image quota
    as a proxy. It is now limited to `utfs.io`, `*.ufs.sh` and `images.unsplash.com`
    (`lib/image-hosts.ts`).
  - Images on other hosts render `unoptimized` instead of failing.
- **Permissions** *(client)*:
  - Brokers can read their own notifications. Bid answers, listing reviews and enquiries were
    sent to them, but every notification route returned 403 and the bell failed on every
    broker page.
  - Staff with no assignment yet can read their own notifications and settings
    (`SELF_ONLY_ACTIONS`). Property, tenant and money actions are still refused.
- **Crash:** the system-admin Portfolio page crashed ("Application error") on a property
  without an `images` field (Sunrise Apartments on dev). Three readers now fall back to the
  placeholder.
- **Mobile layout:**
  - Shared tab bars and dialogs never exceed the screen. Tabs scroll sideways, and dialogs
    scroll inside up to the screen height.
  - The Accounting, Tenants, Portfolio and Units toolbars wrap on phones.
  - The dashboard's mobile menu scrolls and has search (search was hidden below tablet width).
  - Long page titles no longer push past the header.
  - A rendered check of all pages found 0 overflowing pages, 0 crashes and 0 server errors.
- **Broker dashboard:** the "needs your answer" dot was invisible (an inline span has no
  size). It is fixed, with a screen-reader label.
- **Dependencies:**
  - `npm audit fix` (no breaking upgrades), lockfile only. shadcn CLI 4.21.0 → 4.23.1, plus
    patch updates to vite and undici.
  - Express is gone from the tree. It was an optional peer of UploadThing's Express adapter,
    which the app doesn't use.
  - 6 moderate advisories remain, all in UploadThing's `@effect/platform` (see below).

## Email links, account privacy and hardening (2026-11-27, client-approved)

- **Hashed email links (`lib/link-tokens.ts`):**
  - Verification, invite and reset links are stored only as a SHA-256 fingerprint, so
    someone reading the database can't use a pending link. All 8 writers were changed:
    `api/auth` plus the admin users, caretakers, custodians, tenants and broker invite routes.
  - Lookups also accept the plain value (`storedLinkTokenMatch`), so links sent before this
    change keep working until they expire (24 hours at most). Nothing already sent breaks.
- **Separate reset link:**
  - New `User.resetPasswordToken` / `resetPasswordTokenExpiry` fields. Requesting a reset
    no longer cancels a pending verification link.
  - Reset links sent before this change, stored plain in `verificationToken` with a 1-hour
    expiry, are still honoured inside a 1-hour window, then cleared.
- **No account discovery:**
  - `resend-verification` gives the same 200 answer for unknown, confirmed and unconfirmed
    emails.
  - Sign-up with an email that already has an account gives the same answer as a new
    sign-up. An unconfirmed account gets a fresh verification link. A confirmed or
    deactivated one gets the new `sendAccountExistsEmail` ("you already have an account",
    with sign-in and reset links). The existing account is never changed.
  - `forgot-password` and existing-email sign-up now use the same per-email limit as resend.
  - The phone-number check on sign-up still says when a number is taken: an account can't be
    created without a unique number.
  - UI copy changed to match: "Check your inbox" toasts and a neutral "we sent an email" panel.
- **Indexes:** sparse indexes on `verificationToken` and `resetPasswordToken`, so link
  lookups don't scan the users collection. They build on first use.
- **Uploads (`lib/upload-rules.ts`, `api/uploadthing/core.ts`):**
  - All three upload routes refuse SVG (it can carry script) and files whose extension
    doesn't match their type (e.g. `evil.html` sent as `image/png`).
  - Photos must be JPG, PNG, WebP, GIF, AVIF or HEIC. Camera files with no extension pass
    on their type. Existing size and count limits are unchanged.
- **Property photos:** create/update accept only uploaded files (UploadThing hosts) or the
  site's own `/images/…` placeholders, at most 50. Before, any text was accepted: an outside
  tracking image, a `data:` blob or a `javascript:` link.
- **Overload limits (`proxy.ts`):**
  - API writes over 1 MB are refused with 413 before any route reads them. The largest real
    body is a full property structure, about 50 KB.
  - A per-IP ceiling of 600 API calls a minute applies, per instance. Payment callbacks,
    UploadThing and cron are exempt.
  - Search text is capped at 100 characters on the search and marketplace endpoints.
- **Links:** notification links are followed only if they are in-app paths
  (`lib/in-app-path.ts`). The server only ever sets fixed dashboard paths; this is a safety
  net.
- **Caching (latency):**
  - `lib/memory-cache.ts` is a short in-memory cache with one shared load per key. It is used
    for the stored USD/KES rate (5 minutes, cleared as soon as a new rate is stored).
  - Public marketplace responses (list, listing detail, broker listing detail) send
    `public, s-maxage=30, stale-while-revalidate=120` (`lib/edge-cache.ts`), so Vercel's
    edge serves them without reaching the server. Only viewer-independent routes use it.
  - Tests clear the cache after each test (`test/setup.ts`).
- **Verified against a running build:**
  - `{"$ne":null}` reset and verify tokens → 400.
  - A 1.1 MB body → 413. A write from another origin → 403. Malformed JSON → 400.
  - No user agent, or an attack-tool user agent → 403.
  - Resend answers are identical for unknown and registered emails.
  - A malformed public listing id → 404. An outside property photo → 400.
  - Both marketplace detail pages were rendered with test listings (deleted afterwards).

## CI fix and public email (2026-11-27)

- **Why CI failed on `dev` (run 45962846906):** the `biome check .` step failed on
  **formatting** in eight files (line wraps and blank lines), so typecheck, build and tests
  never ran. The `any` warnings did not fail it, because warnings don't stop the job. The eight
  files are now formatted. No code changed.
- **`any` in tests removed** (it was 21 uses, now 0):
  - Response bodies use a shared `ResponseJson` type (`test/utils/api-request.ts`).
  - `TestProperty` has optional `blocks`, so the unit tests need no cast.
  - Redaction tests now check that private fields are **absent**
    (`not.toHaveProperty`), which is stricter than the old `toBeUndefined`.
  - `scripts/wipe-and-reseed.ts` checks the DB connection instead of casting it.
- **Still warnings, not errors:** about 125 `any` uses remain in the broker, attribution
  and commission code (mostly `.lean()` results). Typing them is a refactor across those
  routes, so it was left for a separate change.
- **Public email:** the footer, contact page, FAQ, privacy and terms now show
  `info@custodianhomes.co.ke`. Signed-in help notes, email footers, and the inbox that receives
  contact-form messages still use `support@` (changed on 2026-11-28, see below).
- **Checking Biome on Windows:** with `core.autocrlf=true`, `biome check .` reports every
  file as misformatted (CRLF). To see what CI sees, check an LF worktree:
  `git -c core.autocrlf=false worktree add --detach <dir> stage`, then run Biome there.

## Owner fallback, history, drag-and-drop board, region, hardening (2026-11-28)

Decided with the project lead on 2026-11-28 (the client's answers to the open questions are
still pending; nothing here depends on them).

- **Tasks go to the owner when nobody manages the property.** If a property has no active
  caretaker, agent (a caretaker titled "agent") or custodian, a task that would be left
  unassigned is assigned to the owner. This covers tasks from tenant complaints, recurring tasks
  with no assignee, and new tasks created with no assignee (v1 and v2). If any of those staff
  exist, nothing changes. The task history says why the owner received it
  (`lib/maintenance/assignee.ts` `ownerFallbackAssignee`).
- **Every task needs a property.** An owner who left the property on "All properties" used to
  get a 500 (the model requires it). They now get 400 "Choose a property for this task".
- **History (audit) page for every role** (`/dashboard/<role>/history`, `GET /api/v1/audit`):
  - System admin: everything, and can add notes (`POST /api/v1/audit/:id/notes`, new
    `auditnotes` collection). Entries themselves are never edited or deleted.
  - Owner: entries on properties they own or are assigned to, and their own actions.
  - Custodian / caretaker: entries on properties they are actively assigned to, and their own
    actions, with phone, email and ID numbers hidden.
  - Tenant: their own invoices, leases, account and actions; staff are shown by role, not name.
  - Broker: their own actions and account.
  - Request fingerprints (`ipHash`, `userAgentHash`, `requestId`) are never sent.
- **Newly recorded in the history:** invoices created, issued, edited, voided, deleted and
  generated; payments recorded by hand; online payments; **online payments of the wrong
  amount** (not applied, now visible to the owner); leases created, changed (rent, dates),
  ended and deleted. Writes are best-effort (`lib/audit-records.ts`) and never block the
  action.
- **Drag-and-drop task board** (`@dnd-kit/core` 6.3.1, MIT): owners and caretakers get a
  List / Board toggle on the current task pages; the v2 board uses the same component. Mouse
  drag, touch press-and-hold, and keyboard (Space, arrows, Space). Allowed moves are exactly the
  existing buttons (v1) or the v2 transition rules; every card keeps a "Move to…" menu.
- **Region:** `vercel.json` now sets `"regions": ["hnd1"]` (Tokyo), next to the Atlas
  cluster (AWS ap-northeast-1). Functions run in UTC in every region and the cron schedule is
  UTC, so dates and the daily job are unchanged. Pages and cached responses still come from
  Vercel's nearest edge.
- **Errors never expose system details:** `lib/public-error.ts` passes through the app's own
  messages and replaces database, driver and runtime errors with a generic message (the real
  error is logged). `/api/health` no longer returns the driver error, which could name the
  cluster host.
- **Sessions and sign-in:** tokens are signed and verified as HS256 only (other algorithms and
  unsigned tokens are rejected; existing sessions are HS256). Sign-in takes the same time
  whether or not the account exists, and an account without a password fails like a wrong
  password. Identifier capped at 320 characters.
- **UI:**
  - The desktop sidebar's links scroll inside it, so opening a group no longer pushes
    "Need help?" out of the box.
  - Dropdown lists never run off screen.
  - Page titles get their own row on phones.
  - Every address shown in the app and in emails is `info@`. Contact-form messages are still
    delivered to `support@`.
- **Verified:**
  - In a real browser: 120 overlay checks (every sidebar group at three desktop heights, and
    every dropdown on key pages) and 182 page loads across all roles at phone and desktop
    width, with no overflow or errors.
  - On the dev database: the board's mouse, keyboard and phone moves, and the owner fallback.
    Test data was removed afterwards.

## Sign-out, dependencies, types and lint (2026-11-28, later)

- **Sign-out** is a POST now (covered by the proxy's same-origin check). A GET still works only
  when the browser marks it `Sec-Fetch-Site: same-origin` (tabs on the previous build), so a
  link or image on another site can no longer sign people out.
- **`npm audit`: 0 vulnerabilities.**
  - `overrides["@effect/platform"] = "0.97.4"` patches the advisory UploadThing 7.7.4 pulled
    in (it pins 0.90.3). Every `@effect/platform` function UploadThing calls exists in 0.97.4.
    Its HTTP client calls were run against a local server, and the existing `effect 3.22.4`
    override meets the new peer range. **When UploadThing ships a release on a patched version,
    drop this override.**
  - `vitest` and `@vitest/coverage-v8` are on `~5.0.5` (patched; 5.1.x was too new to
    adopt). `vitest` moved to devDependencies.
- **No explicit `any` left** (it was 145). `lib/lean.ts` types `.lean()` results from each
  model's schema. Eligibility and share-code results are discriminated unions. The broker routes
  now return generic errors via `publicErrorMessage`. No runtime changes.
- **Found while typing (behaviour unchanged, client decision):** `CommissionAgreement` has
  no `taxBps` or `paymentTerms` field, so every accrual uses the default tax rate
  (`DEFAULT_TAX_BPS`) and empty payment terms. Add the fields if agreements should carry their
  own values.
- **Uploads:** a refused upload answered 500 because `UploadThingError` with only a message
  defaults to `INTERNAL_SERVER_ERROR`. It now answers `FORBIDDEN` (403) when not signed in,
  `BAD_REQUEST` (400) for a disallowed file, and `NOT_FOUND` (404) when the feature is off.
- **Mongoose:** `returnDocument: "after"` replaces the deprecated `new: true` in all 37
  `findOneAndUpdate` / `findByIdAndUpdate` calls. The deprecation warning was being logged
  at error level in production. Same behaviour.
- **Flaky test fixed:** the random user-code test failed about 1 run in 30 (birthday paradox
  over 34^6 codes). It now allows up to 3 repeats in 10,000; more than that has odds of about
  1 in 22 million.
- **Lint: 0 warnings** (was 159). The tenant requests unit fetch keys on a stable id string; the
  service-fee refetch counter is documented as a deliberate trigger.

## Sign-in, role screens, installable app and speed (2026-11-29)

UI and wiring only. No rule about who may do what, or about money, changed.

- **Sign-in sometimes bounced back to the sign-in page** after "Welcome back!". The page-load
  "who is signed in?" check could answer *after* the sign-in on a slow connection and wipe the
  new session. Stale answers are now ignored (`use-auth` session counter), and sign-in opens the
  dashboard with a full page load. Sign-out waits for the server before leaving (one toast).
- **"Forbidden" for staff with no property:** the server still refuses them (403), but with
  `code: "NOT_ASSIGNED"` and the message "You haven't been assigned to a property yet. Your
  owner will add you." (`lib/not-assigned`, `notAssignedResponse` in `lib/permissions`).
  `components/common/LoadError` shows it as a calm notice; other errors keep the red box.
- **Own property:** dashboard property cards open the dashboard Structure page, not the public
  listing. On public property and marketplace pages only tenants and signed-out visitors see
  Apply/Request; others see "Only tenant accounts can apply", and an owner on their own
  property gets "Manage this property". Everyone can still browse. The marketplace's Apply
  for signed-out visitors pointed at `/auth/login` (a 404); it now goes to `/auth`.
- **Sample data removed from real screens:** the caretaker home showed the template's sample
  tenants ("Brian Kamau", "Daniel Mwangi") with Approve/Reject buttons that saved nothing, and
  counted properties with a sample id. It now shows real assigned properties, real tenant and
  pending-application counts, and links to Applications. Owner and caretaker Reports count real
  tasks (they read sample tasks from browser storage). The landing page's featured homes are
  real published homes (sample homes linked to missing pages).
- **Layout:** the caretaker "My portfolio" cards squeezed into four tiny columns on phones
  (cut-off labels); fixed. Broker tabs overlapped on phones; they scroll now. Stat icons are
  consistent across roles (Vacant = open door; Open/In progress/Done tasks match). Empty
  "Property distribution" says "No properties yet".
- **FAQ:** "Is my data secure?" no longer names internals (cookies, encryption at rest).
  Payment and multi-property answers corrected. The Privacy page wording is unchanged (legal text).
- **Phones (notch / Dynamic Island / gesture bar):** `viewport-fit=cover`, safe-area padding on
  headers, sheets, the lightbox and page edges, `dvh` heights (no jump when the browser bar
  hides), and the status bar takes the page colour, following the light/dark toggle. The saved
  theme is applied before first paint (no white flash in dark mode).
- **Installable app (phones and tablets only):** `public/manifest.webmanifest` is linked only
  on mobile/tablet (`components/pwa/PwaRegister`, `lib/device`), so desktops never offer an
  install. `public/sw.js` never stores pages or API data (network only; offline page when
  there is no connection) and keeps build files for faster repeat loads. A new release takes
  over at once and the app quietly reloads when the user next returns to it (never while
  typing). `sw.js` is served `no-cache`. The landing-page pop-up (`InstallPrompt`) shows
  after 10 s; "Not now" hides it 3 days, 30 days after 3 dismissals; never when installed or in
  in-app browsers. Android Chrome/Edge/Samsung use the browser's install prompt; iPhone/iPad
  and Firefox get short steps. Icons are generated from the "C" mark (`public/icons`).
- **Android Chrome (follow-up):** Chrome sends its install offer only after some use of the site,
  so Android now shows the menu steps after 10 s and swaps in the Install button when the offer
  arrives. `related_applications` lets Chrome report an existing install, so installed users
  are not asked again.
- **Opening the app:** `start_url` is `/?source=app`. The proxy sends signed-in users to their
  dashboard and signed-out users to the landing page (also for earlier installs that open
  `/dashboard?source=app`). Normal visits to `/` and `/dashboard` are unchanged.
- **Unexpected sign-outs fixed:** `/api/auth/me` treated *any* error as an invalid session and
  deleted the cookie, so a database or network blip signed people out. Now only a bad/expired
  token, a disabled account or a changed `tokenVersion` (password reset; this check was
  missing here) signs out. Database trouble is retried (3 tries); if it persists the route
  answers from the verified token (`degraded: true`) and the client re-checks after 30 s. No
  error is shown. API routes still check the account on every call.
- **Sessions renew while used** (`lib/session`): signed out after 7 days without a visit on the
  web, 30 days in the installed app (it sends `x-app-mode: standalone`). Renewed at most every
  12 h, and when a tab or the app comes back after an hour.
- **Looked signed out on phones:** the public pages' phone menu always said "Sign in"; it now
  offers "Go to dashboard" when signed in. The dashboard logo opens the dashboard Overview
  instead of the public site.
- **Hero:** "For Owners" is now "Manage properties" (first "For Homekeepers", replaced the
  same day at the client's request; covers owners, custodians, caretakers, agents,
  brokers) and opens `/dashboard`, i.e. each person's own workspace or sign-in.
- **Speed:** fonts are self-hosted via `next/font` (no blocking request chain to Google;
  Google Fonts hosts removed from the CSP). Property edit/delete dialogs mount only when first
  opened (the platform admin's Portfolio went from 42 requests to 8). The unread-count bell
  reuses a count from the last 15 s and shares one request between bell and list.
- **Still open:** the platform admin home's "Platform reach" bars are decorative, not data.
  Reports count up to the first 100 tasks (the task list's page size).

## Team invites and structure page on phones (2026-11-29, client-approved)

- **Owners can invite their team again.** `POST /api/v1/caretakers` and
  `POST /api/v1/custodians` failed for every owner with "ownerId is required when inviting …
  as system-admin": the Team screen sends no `ownerId`, and the server only defaulted it for
  custodians. An owner's invite now goes to their own team when no owner is named, even
  before they add a property (the same default the team-member lookup in
  `/api/v1/users/search` already used). Naming another owner still needs an assignment on
  that owner's property (403 otherwise). System-admins must still name the owner.
- **Structure editor at 390px:** block rows stack (name; rent + purpose; duplex + remove)
  and floor rows use three columns (floor / label / units; purpose + duplex; unit names +
  remove). Desktop keeps one row.
- **Current occupancy:** heading on its own line, the three counts in equal columns, dots in
  the property-card badge colours (occupied grey, vacant green, maintenance amber) so they no
  longer look alike.

## Team requests, property status, money display and stale code (2026-11-29, client-approved)

- **Team requests (new `TeamMembership` model, `lib/team-membership`).** Inviting an
  existing, active caretaker, agent or custodian now sends a request (in-app notification,
  email, and an Accept/Decline card at the top of their dashboard). Nothing on their account
  changes until they accept; then the requested privileges apply and they appear on the
  Team page and in property pickers. Accounts the invitation creates (email or phone) join at
  once: activating the account is the acceptance. The owner's side sees "Waiting for an
  answer" with Cancel. API: `GET /api/v1/team-requests?view=sent|received`,
  `POST /api/v1/team-requests/[id]` (`accept`/`decline`), `DELETE` to cancel.
  - Root cause of "the caretaker was silently absorbed": linking only rewrote the person's
    privileges/name; team lists and pickers only showed staff already assigned to a
    property, so a new member never appeared and could never be picked. It also let an
    owner change another person's account without consent.
  - **One owner at a time.** A request to someone on another owner's team is refused with a
    clear message, and so is accepting while on another team. Leaving and removing are
    covered in the next section.
  - Team lists (`getStaffIdsForOwner`) include accepted members; the custodian and
    caretaker privilege/title routes use `getTeamOwnerId` (membership, else assignments).
  - **New rule:** a property may only be given staff on its owner's team (accepted request
    or already working on one of the owner's properties). Staff already on the property stay.
    Data scoping (what staff can see) is unchanged and still assignment-based.
- **Property status:** a "Property status" control on the Structure page (Vacant / Occupied /
  Under maintenance), for the owner, custodian, and caretakers/agents with "Edit property"
  (server unchanged). Stored values stay `available`/`occupied`/`maintenance`; screens show
  Vacant / Occupied / Under maintenance (`lib/status-labels`).
- **Large sums:** stat cards step the value size down by length and wrap after "KES", so
  amounts like KES 12,450,000 always fit a phone card in full, never abbreviated. Money is
  stored as whole shillings (invoices) and cents (payments), safe far beyond these sums.
- **UI:** landing buttons are equal full-width on phones and read "Manage Properties"; the
  notifications panel no longer runs off the left edge on phones; the occupancy strip shows
  numbers above labels so "Under maintenance" fits.
- **Stale code removed:** PlaceholderPage, unused UI parts (progress, radio-group,
  separator, old Radix toast/toaster), `use-local-store`, `use-mobile`, `TenantUnitsView`,
  an unused test helper, packages `framer-motion`, `@radix-ui/react-radio-group`,
  `@radix-ui/react-toast`; `@types/jsonwebtoken` moved to dev dependencies. The caretaker
  Tasks page no longer looks the user up in the sample list.
- **Bug found while removing stale code:** the property page, marketplace listing and
  contact form used the old toast system, which was never mounted, so "Application
  submitted", errors and "Message sent" never appeared. `hooks/use-toast` now shows them
  through sonner.
- **Platform reach** (platform admin home) shows real new accounts per month for 12 months
  (`GET /api/v1/admin/signups`, Nairobi months) instead of made-up bars.
- **Reports** (owner and caretaker) use exact totals from `GET /api/v1/tasks?summary=1` (same
  scope as the list) instead of counting the first 100 tasks.

## Leaving and removing team members (2026-11-29, client-approved)

- **Leave team:** caretakers, agents and custodians have a "Your team" card in Settings with
  "Leave team" (with a confirmation). The owner is notified. `POST /api/v1/team/leave`.
- **Remove from team:** owners remove caretakers, agents and custodians from the Team page;
  custodians with "assign privileges" remove caretakers. `DELETE /api/v1/team/members/[id]`.
- **What ending a team place does** (`lib/team-leave`, both cases):
  - every assignment on that owner's properties is revoked at once, so all access ends;
  - the membership becomes `removed`; owner-given privileges and the agent title are cleared;
  - open tasks on those properties follow the owner-fallback rule: to the owner when no other
    caretaker, agent or custodian covers the property, otherwise unassigned for the remaining
    team; done and cancelled tasks stay as history;
  - the account stays active, so the person can accept another owner's request.
- **Custodian "Revoke" is now "Remove from team".** For owners, `DELETE
  /api/v1/custodians/[id]` no longer switches the custodian's account off; it removes them
  from the team. Only platform admins deactivate accounts (Users page).

## Privileges, access notices, a broker data leak and page review (2026-11-30)

Found by testing every page with test accounts at phone and desktop width, and by clicking
through join, leave and remove on both.

- **Security: broker lists were not scoped.** `GET /api/v1/brokers/agreements` and
  `GET /api/v1/brokers/authorizations` returned every owner's commission agreements and broker
  authorizations to any signed-in account, tenants included. Now: brokers see their own,
  owners those on properties they own or manage, system admins all, anyone else 403
  (`lib/broker-view-scope`).
- **All 12 caretaker privileges can be switched on** (decision 2026-11-30). The Team page
  showed 5; manage units, move requests, invoices, complaints, announcements, messages and
  documents could not be granted anywhere. The switches are now grouped and labelled (the
  column headings used to be hidden). Nothing is on by default.
- **Unchanged by decision:** a caretaker without "Manage tasks" sees no tasks, not even ones
  assigned to them.
- **"No access yet" instead of "Forbidden".** Pages a person may not use show a calm notice
  (`LoadError`, `lib/not-assigned`), hide the buttons they can't use, and don't request data
  the server would refuse. The structure page follows `edit_property` (status, structure) and
  `manage_units` (service fees, unit actions).
- **Fixed on screen:** the owner's rent bars never showed; notifications ran off the screen
  (now a wrapping list); a reload opened the wrong sidebar group; the home page's
  "Create an account" text was invisible; badges sat under the property card buttons; the
  users table cut off its last column; raw values (available, pending, in-progress) shown
  as Vacant, Pending, In progress.

## Phase two: screens for every server feature (2026-11-30, decisions recorded)

- **Leads** (owners, custodians, system admin; not caretakers, as the server has it): add,
  then new → contacted → approved/rejected → converted to a tenant. Fix: owners now see leads
  they own even without a property; converting a lead with no property is refused (409).
- **Property claims:** owners claim a property they don't own from its public page; the system
  admin reviews (Property claims page) with a note. Approval = full management alongside the
  owner, unchanged. New `GET /api/v1/admin/property-claims`; claimants are notified
  (`property:claim-decided`) and decisions audited; claiming your own property is refused.
- **Access** (owners): who has access to each property and the history, read-only.
- **Broker agreements:** owner Brokers page lists agreements and can end one; attributions
  tab read-only. System admin **Attributions** page resolves disputes (reason + new source or
  verified broker).
- **Money fix (decision):** owners' "first month's rent" agreements were saved at 0%, so brokers
  earned nothing (commission = rate × rent). The form now asks for the % (starts at 100%).
  Existing 0% agreements are flagged on screen; nothing stored was changed.
- **Permission fix:** owners could not authorize brokers on their own properties (the check
  never carried the property's owner). Now it does (`lib/brokers`, `brokerScopeResource`).
- **User-code lookup** on the system-admin Users page.
- Rate limits added to claim submit/review, dispute and terminate; empty states answer 200
  (tenant with no home, broker with no profile, viewing an occupied home).
- Still without a screen, by design: `/assignments` invites (grant/accept/revoke stay behind
  the Team page) and `/capabilities` (internal).

## Final check, docs and hardening (2026-11-30, last round before client answers)

- **Security:** a dispute can only move credit to a verified broker (and a matching agreement),
  checked on the server. Custodians can't attach a lead to another owner's property. Lead
  fields are length-capped; claim and dispute routes use `readJsonBody`.
- **Notifications:** system admins are told when a property claim arrives
  (`property:claim-submitted`). History labels added for team, claim, broker and attribution
  events (they showed as raw codes).
- **Speed:** indexes for the owner's leads list, the claims queue and the attributions list
  (Mongoose builds them on start); the broker dashboard loads its lists together instead of one
  by one; the dispute dialog loads brokers only when opened.
- **Screens:** empty and loading rows in wide tables stay visible on phones (shared `Table`);
  the broker sees property names and the real commission terms (a first-month agreement always
  showed "100%"); Settings badges say Owner/Agent; FAQ heading shown once; tenant move-in and
  move-out cards and the units table fit phones; sidebar role names are consistent.
- **Docs:** `README.md`, `docs/PROJECT_STRUCTURE.md` (every model and API area now listed),
  `CONTRIBUTING.md` (repository, counts, scripts, env vars, Windows notes, the stage → dev →
  live release path, API checklist pointer) and `.env.example` (`CRON_SECRET`, release flags).
- **Kept as is (decision):** the home page stats band ("40+ Listings · 95% Happy tenants · 24/7")
  stays; it is a question for the client.

## Exact unit counts and saving homes without an account (2026-11-30, lead-approved)

Decisions (project lead, 2026-11-30): "Vacant" means vacant **units**; exact counts show on
public listings, Portfolio cards, dashboard totals and dashboard property tables; the word is
"Units"; a property's own status stays manual. Signed-out visitors can save homes and units on
their device; when a **tenant** signs in, those are added to the account and cleared from the
device; other roles leave them on the device.

- **Unit counts:** `GET /api/v1/units?summary=1` returns exact counts by status, in total and per
  property, scoped exactly like the units list (tenant: own tenancy property; owner: assignments;
  staff: assignment scope; broker 403). With nothing in scope it returns zero counts, not an
  empty page. `lib/unit-counts` adds `unitsTotal` / `unitsVacant` to public property rows
  (listings, recently viewed, favourites; a saved home that is no longer public shows none).
  Cards read "3 of 10 units vacant"; staff cards add occupied and under-maintenance counts.
  Owner, system admin, custodian and caretaker dashboards, the caretaker portfolio and both
  reports pages count units (occupancy = occupied units ÷ all units); the property tables gain
  a "Vacant units" column. The property filter chips on Portfolio still count properties by
  their manual status.
- **Fix:** the property list hook asked for the default 10 rows; it now asks for 100, so owners
  with more than 10 properties see them all.
- **Privacy:** one list of hidden fields for every public property response
  (`PUBLIC_PROPERTY_FIELDS` in `lib/public-property`): owner, creator, staff ids, the
  duplicate-detection hash, merge target, lifecycle and soft-delete fields.
- **Hardening:** the units list rejects invalid `propertyId` / `blockId` / `tenantId` and an
  unknown `status` with 400 (they reached the database as is).
- **Device saves:** `lib/device-saves` keeps only ids (at most 50 homes and 50 units) in the
  browser. The heart saves there when signed out (it used to send people to sign in). A new
  public **Saved** page (`/saved`, not indexed, linked in the header when signed out) lists them
  through `POST /api/v1/saved/lookup`, which returns only what the public listing page shows:
  published, vacant homes and vacant units on them, with the same fields. `DeviceSavesSync`
  (root layout) calls `POST /api/v1/favourites/merge` once per sign-in for tenants: it only
  adds, skips anything already saved, applies the same rules as saving one at a time, and
  returns how many were new ("Added 2 saved homes to your account"). The device list is cleared
  only after the account has them; if the request fails they stay and are tried again later.
  Both routes are rate-limited, accept at most 50 valid ids per kind, and reject unknown
  fields and operator objects.

## Install prompt, old name removed, request limits (2026-12-01, lead-approved)

- **Install prompt:** steps rewritten for the menus as they are now (checked 2026-12-01).
  Safari on iOS 26 keeps Share inside the ••• menu; Chrome on Android names the item
  "Install app", "Add to home screen" or (from v150) "Install and create shortcut"; Chrome on
  iPhone has Share in the address bar. Browsers are told apart by their real signals, not only
  the user agent: Brave by `navigator.brave`, Edge/Opera/Chrome by
  `navigator.userAgentData.brands`; the iOS version comes from Safari's `Version/NN`.
  Browsers that may not offer it on iPhone (Brave, Opera, others) are sent to Safari.
  `installSteps()` in `components/pwa/InstallPrompt` is the one place for the wording.
- **Old name gone (decision: rename with no sign-out):** session cookie `keja-token` →
  `ch-session`. The old cookie is still accepted; `/api/auth/me` re-issues it under the new
  name and removes the old one, and every sign-out clears both (`lib/session-constants`).
  Browser storage `keja-theme`, `keja-nav-open-group`, `keja-store:*` → `ch-*`: the theme
  boot script copies old values across once. Report downloads are `custodian-homes-…json`.
  Docs, scripts, test fixtures and `.env.example` use Custodian Homes; the database name in
  examples is `custodian-homes` (the real one). Kept on purpose: the dev encryption-key seed
  (changing it would make dev data unreadable), the old domain's redirect notes, and the
  history in the rebrand plan.
- **Request limits (was an open item):** the proxy now checks every JSON API write: the real
  body size (a body sent without a length header used to skip the 1 MB check), and no text
  field over 20,000 characters, list over 2,000 items, object over 500 fields or nesting
  deeper than 32 (`lib/body-limits`). This covers all ~100 free-text fields at once.

## Clean sweep: settings, notifications, Kiswahili, landing page and security (2026-12-01, lead-approved)

Decisions (project lead, 2026-12-01): build every settings switch as its name says; SMS through
Africa's Talking for urgent notices; marketing = a Monday new-homes email plus system-admin
announcements; English + Kiswahili (French dropped); the hero shows the newest real listing;
footer social icons link to each platform's home page until our accounts exist; settings are
split into sub-pages for every role.

- **Security:**
  - **Account takeover closed:** `PATCH /api/v1/users/me` set a new password for any signed-in
    session without the current one. It now does so only for an invited account within 30
    minutes of opening its own email link (`passwordSetupUntil`), and never once a password was
    chosen (`passwordSetAt`, recorded on sign-up, sign-in, reset and change). First-set also ends
    other sessions.
  - **New `/api/auth/security`:** change password (current one required) and sign out other
    devices; both bump `tokenVersion` and keep this device signed in.
  - The public share-link endpoint no longer returns the broker's account id, agreement id or
    listing/property ids, and checks the unit id.
  - Images over plain `http:` are no longer allowed by the content policy (live listings are
    all https). `/saved` is kept out of robots; `/auth` is no longer in the sitemap.
  - A broker share link opened in a new tab without `rel="noopener"`; fixed.
- **Bugs:**
  - The hero card ("Terracotta Loft, Westlands") was made up and opened `/properties/p2` (404).
    It now shows the newest published, vacant home.
  - Signed-in owners and staff saw only their own homes on the public "Find a Home" page and the
    landing page (`?scope=public` added; public pages use it).
  - Rent-overdue notices only went out when someone opened an invoice list. The daily job now
    sends them (last 60 days; each invoice once).
  - The role cards on the landing page linked to dashboards signed-out visitors can't open;
    they now open sign-up with the role chosen (`/auth?tab=signup&role=…`).
  - Emails used the old blue brand colour; they now match the site's terracotta.
- **Settings for every role:** `/dashboard/<role>/settings` lists Profile, Sign-in & security,
  Notifications, Language, and Payments (owners), Your team (custodians, caretakers) or
  Business profile (brokers). System admins and brokers had no Settings before.
- **Notifications that do what they say:** Email (all email); the role switch (owner "Portfolio
  alerts", custodian/tenant "Complaint updates", caretaker "Tenant requests") controls those
  emails; SMS for payments received, rent overdue, tasks assigned and move-ins approved (needs
  `AT_USERNAME`, `AT_API_KEY`, optional `AT_SENDER_ID` in Vercel); Marketing emails (Monday
  digest, admin announcements on the system admin's Communications page, signed one-click
  unsubscribe incl. List-Unsubscribe headers).
- **Kiswahili:** public pages, sign-in, menus, page titles, settings, the install prompt, cards and
  the saved page; EN | SW switch in the header and phone menu. Remaining dashboard screens and
  emails follow in the next release; Terms and Privacy stay English until reviewed.
- **Landing page and footer:** footer regrouped (Explore · Company · Legal, three columns at every
  width), filler lines removed, seven social icons (Simple Icons 16.39, CC0; LinkedIn's own mark).
- **Install prompt:** iOS 26 steps shortened to fit two lines.
- **Floors and uses (decision 2026-12-01):** level 0 is the Ground floor, below it Basement 1–5
  (units B1A, B2A…), above it Floor 1, 2… (units 1A, 2A…); one place names floors
  (`lib/floor-names`). Before, a basement showed as "Floor -1" and its units were named "GA",
  clashing with the ground floor. Uses: Homes, Shops (stored as `commercial`), Offices,
  Parking, Storage, Other (`PURPOSE_LABELS`). A parking floor or block holds no units and no
  duplexes (checked in the editor and on the server, `structureProblems`); units and whole
  properties can't be "parking". Floors are stored lowest first (the next floor is the one a
  duplex reaches into), whatever order the editor sends. The editor has Add floor above / Add
  basement, shows each level's name and lists floors top first. Bulk generate adds basements
  (with their use) and shops or offices from the ground up to a chosen floor, homes above;
  duplexes only between home floors. Listing cards count by use ("Homes: 3 of 12 vacant ·
  Shops: 1 of 4 vacant"); the property page tags shop/office floors and lists parking floors.
  Owners listing a property for sale: not now (brokers already can).
- **Screens:** phone menu lists every group open (a one-link group such as Overview is a plain
  link); stat cards are two per row on phones; tenants without a home no longer see complaint
  counters or move-out/move-in buttons they can't use; Find a Home and property pages have the
  site footer; "Block Block A" fixed; zero status chips and the public "Caretakers" count removed.
  Marketplace (agent and broker listings) is linked from the menu and Find a Home once broker
  listings are switched on; unit pages link back to Find a Home → Units.
- **Building types and the generator (decisions 2026-12-01):** the generator describes a
  building the way an architect does ("B2 + G + M + 5 + PH": basements, ground floor,
  mezzanine, upper floors, penthouse or rooftop), with shops, stalls or offices on the lower
  floors and homes above, and adds it as a new block (existing blocks are never replaced).
  Every floor can set its unit type (single room, bedsitter, studio, 1–5+ bedroom) and size.
  New, each editable per floor afterwards:
  - **Duplexes and triplexes:** a home spans 2 or 3 floors (named "1A-3A"); every floor it
    reaches is recorded, and none of them can be removed while it is let.
  - **Servant quarters (DSQ):** the owner chooses per floor of homes — none, included with
    each home ("2 bedroom + DSQ"), or let separately as its own unit ("1A-DSQ"). Separate
    DSQs are added and removed with their home; an occupied one blocks the change.
  - **Hostel rooms:** rooms of 2–6 beds, each bed let on its own ("1A-1", "1A-2"); bed
    spaces must fill whole rooms; no duplexes.
  - **Houses:** a block can be an estate or compound of houses ("House 1", or the block's
    prefix), each with a style (bungalow, maisonette, townhouse, villa), storeys and DSQ.
  - **Unit numbering** per block (1A or 101, optional prefix); **stalls** are a use.
  Unit tables and the public property page show what each unit is ("Duplex · 3 bedroom +
  DSQ", "Maisonette · 2 storeys"). The public unit card also showed "Floor -1" / "Floor
  Ground floor", a raw "available" status and "0 m²"; fixed.

## After the release: tidy-up (2026-12-01, lead-approved)

- **Property page in Kiswahili:** the public property page (units, availability, the apply
  form and its messages) now follows the language switch, as the release notes said. Floor
  names ("Ghorofa ya 3"), unit types and statuses translate through the shared helpers, which
  take an optional translate function (`lib/i18n/plain`); everything else stays English.
  Its price uses the shared money format, and size is hidden when not entered.
- **Houses:** units in a houses block are labelled "Houses" instead of "Ground floor" in the
  tables, cards and the public availability list.
- **Wording:** "simplex" is gone from screens ("single floor"); the floors-above choices read
  correctly for triplexes too.
- **Tests** for the houses and hostel rows in the editor, unit descriptions and translated
  floor names.

## Menus, footers and your own homes (2026-12-01, lead-approved)

- **Sign in / out once:** sign in, sign up, resend and sign out are single-flight in
  `useAuth`; a triple tap sends one request and shows one message.
- **Menus for every role** use one group order: Overview · Properties · Listings · My home ·
  People · Operations · Finance · Administration · Browse · Account (Notifications, Settings,
  History). Grouping now merges by group, which also fixed a second "People" group for
  caretakers with tenant access. Every menu has **Browse**: Find a Home, and the Marketplace
  once broker listings are on. The phone menu no longer focuses search (no keyboard pop-up).
- **Footer bar on every page** (public, sign-in, dashboards): © Custodian Homes and the
  EN | SW switch, which left the top bar and phone menu. The footer email moved out (the
  Contact page has it).
- **Your own homes on public pages:** `GET /api/v1/users/me/homes` (signed in, ids only,
  never cached) lets cards and the property page say "Yours", "You manage" or "Your home",
  with Manage / Go to my home in place of Apply.
- **Speed:** the public listing (`?scope=public`) is edge-cached for 30 s. The rest of the
  delay for Kenyan users is distance to Tokyo (functions and Atlas); moving both is the
  project lead's call.

## Kiswahili everywhere, units on Find a Home, footers (2026-12-02, lead-approved)

- **Dashboards in Kiswahili** (decision: "Do it now"): every dashboard page, dialog, toast,
  placeholder and status/role label now follows the language switch. About 1,700 new
  dictionary entries (`lib/i18n/sw.ts`). Floor names built as "Floor 3" / "Basement 1"
  translate by pattern. Terms and Privacy stay English until reviewed.
- **Emails and notifications in the recipient's language** (their saved Settings → Language):
  account emails (verify, reset, welcome, invite, "account exists"), payment, overdue, lease,
  complaint, task, broker, team and claim notices, the Monday digest and announcements. The
  in-app row and SMS use the same wording. Invites use the inviter's language; sign-up uses
  the visitor's. `notifyUser({ …, localize: (t) => ({ title, body, email }) })`.
- **Find a Home → Units** lists every vacant unit in published buildings
  (`GET /api/v1/units/vacant`, edge-cached) with search, type, max rent and bedrooms. It was
  wired to Marketplace listings, so it was empty.
- **Footer** rests at the bottom of short pages on dashboards too; the marketplace detail
  pages and the property page's loading/not-found states now have the site footer. The
  caretaker Reports page no longer leaves an empty gap when a caretaker lacks the task and
  rent privileges.

## Visits, Somali, new Terms and Privacy (2026-12-02, client-approved)

- **Visit tours** (decisions in pop-ups, 2026-12-02):
  - Only signed-in tenants book, from a unit card ("Schedule a visit") or the property sidebar
    (buildings with no units are visited as a whole). Signed-out visitors are sent to sign in.
  - Host: the property's caretaker/agent, else its custodian, else the owner (same rule as
    tasks). Confirmed at once; both sides get an in-app notice and email in their language,
    and a reminder the day before (cron step `visit-reminders`).
  - Times: each property's weekly visiting hours (default Mon–Sat 09:00–17:00, East Africa
    Time), edited by staff on the Visits page; 30-minute slots, on the hour or half hour.
  - Limits: 1 upcoming visit per unit, 3 in total, 2 hours to 30 days ahead.
  - **No double booking:** three unique indexes on booked visits (host + start, unit + start,
    tenant + start) make the database refuse a second booking even when two people press
    Book at the same moment; the loser gets "That time was just taken" and fresh times.
    Because every schedule sits on the same half-hour grid, two 30-minute visits can only
    overlap if they start together, which those indexes forbid.
  - Tenant cancels freely; staff cancel with a reason. After the visit, staff record the
    outcome. On a successful one they can **reserve the unit for that tenant for 7 days**:
    it leaves Find a Home and the property page (except for that tenant), other upcoming
    visits to it are cancelled with a notice, and staff can release or extend it from the
    unit tables. It returns to the market by itself when the time runs out.
  - New pages: `/dashboard/<role>/visits` for tenants, owners, custodians, caretakers and
    the platform admin. New API: `/api/v1/visits`, `/visits/slots`, `/visits/:id`,
    `/units/:id/reservation`, `/properties/:id/visit-hours`.
  - No migration: new collection `visits`; optional fields on units (`reservedUntil`,
    `reservedForUserId`, `reservedVisitId`) and properties (`visitHours`).
- **Somali** (decision: full third language): EN | SW | SO switch on every page and in
  Settings → Language; every dashboard, email, notification and SMS. `lib/i18n/so.ts` has
  the same 2,181 keys as Kiswahili (a test enforces it). Written by the development team: a
  fluent Somali speaker should review before wide launch.
- **Terms of Service and Privacy Policy rewritten** (approved; to be revisited when the
  platform is complete) in English, Kiswahili and Somali, describing what the platform
  actually does: roles, listings and claims, payments to the landlord, visits and
  reservations, brokers and commission, notifications, data collected, who sees it, service
  providers, storage in Tokyo, retention, security, rights under Kenya's Data Protection Act
  and cookies. English prevails. A lawyer should read both before wide launch.
- Server error messages in the visit screens and the shared list error box now show in the
  reader's language.
- **Second translation sweep:** a stricter audit (every interface string in the source,
  rendered on every page for every role at phone, tablet and desktop width) found ~160 labels
  that never had a dictionary entry (stat-card labels, subtitles, privilege names, access
  statuses, weekday/month names). All now in Kiswahili and Somali. Dates across the app follow
  the screen's language (`formatDate`, `lib/i18n/dates`), with Somali names built in because
  browsers lack them; billing periods ("Sep 2026") translate too.

## Tenants without accounts, brokers, Marketplace on (2026-12-02, client-approved)

- **Tenants without accounts:** Tenants → Add tenant has "Doesn't use the platform": a name is
  enough, no account is made and nothing is sent. Units → Assign tenant has a "New tenant" tab
  to add and place such a tenant in one step; Unassign works from the unit as before. Leases,
  invoices and payments are unchanged (they already point at the tenant record). "Invite"
  later uses the same email/phone steps as adding a tenant; once they have an account the unit
  moves over to it. The unit editor now only offers status changes the server accepts, with a
  shortcut to Assign/Unassign (occupancy still follows the tenant in the unit).
- **Brokers bring clients, nothing more** (client): the owner's team still hosts visits and
  decides applications. **One broker per unit**: a unit, its block or its property can't be
  approved for a second broker (grants and bid approvals refuse with "Another broker is
  already approved for this home"; other brokers no longer see "Request to list"). The unit
  shows "Listed by <agency or broker name>" on the Marketplace, the property page and Find a
  Home; applying there credits the broker, who is told about the application and about
  visits (booked, cancelled, outcome) without the visitor's name.
- **Marketplace switched on** in production (`BROKER_BIDS_ENABLED=true`, client request), with
  clear states: couldn't load (retry), nothing listed yet (check back soon), no matches.
- **Menus:** Browse (Find a Home, Marketplace) is the last group in every menu.
- **Screens checked** at 390 / 820 / 1440 in English, Kiswahili and Somali (no sideways scroll,
  dialogs fit the screen, no console errors). Add tenant now puts email above phone (the phone
  box was cut off). History labels, credit sources and the broker empty states are translated;
  the Marketplace deposit line is one sentence with placeholders.

## Marketplace for buying, Find a Home for renting (2026-12-03, client-approved)

- **Marketplace = homes for sale.** It lists owners' homes for sale and brokers' "for sale"
  listings. Brokers' "for rent" listings moved to Find a Home ("From brokers"). Owners' rental
  listings are no longer listed on the Marketplace, but their links and broker share links
  keep working (and keep crediting the broker).
- **Owners sell** from the new menu link Properties → Homes for sale: a whole property or one
  unit they own, filled in from the property (photos, rooms, size), price and description
  added. Custodian Homes (system admin) approves it like broker listings: live 60 days,
  renewable, an edit sends it back for review. Tenants, leases and rent are not touched.
- **Buyers** send an enquiry from the listing; it goes to the owner (contacts stay private).
- **Brokers can help sell** (client: "like rentals"): a broker asks with a % of the final sale
  price; the owner accepts, counters or rejects; one broker per home; the broker gets a share
  link and "Listed by <broker>". Buyers who come through the link are credited to the broker,
  who sees only those buyers.
- **Sale commission** = rate × final sale price, recorded when the owner marks the home sold
  and says the broker's buyer bought it. It is paid outside the platform: the owner marks it
  paid, the broker confirms or disputes, the system admin settles a dispute (amount owed or
  no commission). It is separate from rental commission.
- **Terms and Privacy** updated in all three languages (sale clause, enquiries and who sees
  them); needs the lawyer's review with the rest of the legal text.

## Automatic listing check instead of manual approval (2026-12-03, client-approved)

- **What it replaces:** the system admin's approval of owners' homes for sale and brokers' own
  listings (rent and sale). It also runs when an owner turns on Published for Find a Home
  (before, that was instant with no check). The system admin's own changes skip it.
- **What it checks (platform data only, no outside services):** contact details or links in
  the name, title, description or area (phones, also written in words in EN/SW/SO; emails;
  websites; WhatsApp/social handles; other property websites); name rules (no ALL CAPS,
  emojis or decorative symbols, repeated symbols such as `!!`, shouting words like cheap or
  urgent, at least 3 letters); photos matching another home or used twice in one listing;
  the same home already listed (same name and place, same exact address, another broker with
  the same owner phone). "Airbnb" is allowed (a way of letting, not another website).
- **Outcome:** nothing found → live at once (`reviewedByUserId: "auto-check"`). Anything
  found, a photo it cannot read, or any error → "Under review" for the system admin, who sees
  every finding and the matched homes (`ListingCheck` records). Listers see only what they
  can fix; possible duplicates stay private. A rejection or take-down sets a hold: the next
  submission goes to a person.
- **Many at once:** a submission is claimed as "submitted" before it is checked, so two
  submissions of the same home in the same moment see each other; a double click gets 409; a
  result is saved only if nobody edited the listing meanwhile.
- **System admin (Brokers & Listings):** Find a Home properties (To review / On Find a Home),
  Owners' homes for sale (To review / Live / Commission disputes), brokers' listings
  (Listings to review / Live listings with mandate letters). Every live listing has Take
  down (with a reason the lister sees). The page is no longer hidden behind the broker flag.
- **Older Find a Home properties** stay published; their photos are fingerprinted a few
  each night so new listings are compared with them. Editing one re-checks it.
- **Also:** public menu regrouped (Home; Homes: Find a Home, Marketplace, Saved; Pricing) with
  icons, hints and a light/dark switch on phones; release flags edge-cached; Terms (section 5)
  and Privacy (how we use data) describe the check in all three languages.

## Still open

- **Home page stats** ("40+ Listings · 95% Happy tenants · 24/7 Care support") are hardcoded:
  client to confirm real figures or remove them.
- Private files need a paid UploadThing plan. Task photos and receipts rely on unguessable
  links that are only returned to people allowed to see the task.
- The general rate limiter and the new per-IP ceiling are in memory per server instance.
  Large distributed floods are handled by Vercel's built-in network protection. Vercel's
  Firewall rules and Attack Challenge Mode are dashboard settings, left to the client.
- **Somali and the legal pages** need review by a fluent Somali speaker and a lawyer.
- **Atlas backups are inactive** on the cluster (Tokyo, 3-node replica set). Turn on
  continuous or snapshot backups in Atlas; nothing in the app can replace them.

## Local `.env` note

Next.js expands `$` in `.env` values, even inside quotes. If `EMAIL_PASS` (or any secret)
contains `$`, write it as `\$` in your local `.env`, or SMTP fails with `535` (bad
credentials). Vercel's environment variables are used as is and are not affected.

## Data change already made (dev database only)

Units **GA** and **GB** had a tenant account linked as occupant, but no tenant record and no
lease. Both were set to `available` and the occupant link removed, using
`scripts/fix-orphaned-occupied-units.ts`. A backup was taken first and is kept off-repo.
**Nothing was changed on the main database.** Run the script there (dry run first) only if
the same problem shows up.
