# Release `stage` → `dev` (2026-12-05)

Top bar for signed-in users, Identity & verification (KYC) in Settings, button spacing and a
profile fix. Merge without squashing.

## Before you merge

- `npm ci && npm run typecheck && ./node_modules/.bin/biome check . && npx vitest run && npm run build`
  must be green (checked on `stage` before the push).
- **No migrations.** One new optional field, `User.emailVerifiedAt` (default `null`); it is
  set the next time someone confirms an email. Older accounts show "Confirmed" without a date.
- **New packages:** `@radix-ui/react-dropdown-menu` 2.1.15 (the account menu), pinned to the
  version that shares the Radix packages already installed; `libphonenumber-js` 1.13 (phone
  rules, no dependencies). No new environment variables.
- **Region:** functions already run in Tokyo (`vercel.json` `regions: ["hnd1"]`, next to the
  Atlas cluster). A response header such as `x-vercel-id: bom1::hnd1::…` means the visitor
  reached the nearest edge (Mumbai) and the function ran in Tokyo. Nothing to change.

## Decisions (project lead, 2026-12-05)

| Question | Decision |
|---|---|
| Where the top bar shows | On every page, public and dashboard. The dashboard menus lose their Browse group (this replaces the 2026-12-02 rule "Browse at the bottom of every menu"). |
| Where "Saved" goes | Tenants and members: their account's Favourites. Everyone else: the device's `/saved` list. |
| ID number | Not asked at sign-up or in Profile any more. Optional for members, tenants and staff. Owners, property managers, developers (role `admin`) and brokers give it in Identity & verification to be verified. Nobody is blocked at sign-in. |
| Identity & verification pages | ID number; Email and mobile; Documents (owner accounts: the old Verification section moved here); Business (brokers: a link to their business profile). |
| Mobile check | Status only: mobile numbers show "Not confirmed" with a link to Profile. No SMS codes (Africa's Talking is not set up). |
| Phone numbers | Checked with Google's numbering rules (`libphonenumber-js`, the rules Android and WhatsApp use), **mobile numbers only**. Kenya: +254 then 9 digits starting 7 or 1; typing 0712 345 678 or 712 345 678 gives +254712345678. Extra or missing digits and landlines are refused. |
| Numbers saved before | Keep working (sign-in, invites that find the account). The check applies when a number is entered or changed; Profile marks an old one "This number doesn't look right" so the person can fix it. |

## What changes for people

- **Top bar everywhere.** Home, Find a Home, Marketplace (behind its flag), Saved and Pricing,
  then the bell and a round account button (name, role, Dashboard, Settings, Sign out). On
  phones in a dashboard there is one menu button; its sheet lists the dashboard pages and then
  the same public links once. The dashboard's own header row keeps the page title and search.
- **Identity & verification** is the second item in every role's Settings
  (`/dashboard/<role>/settings/kyc`), with its pages at `/settings/kyc/<page>`. Each page shows
  where it stands (Added, Optional, Needed to verify, Checked, Being checked…).
- **Owners** must add their ID number before sending verification documents. The system
  admin's verification queue now shows the ID number.
- **Old links still work:** `/dashboard/admin/settings/verification` (in emails already sent)
  redirects to `/dashboard/admin/settings/kyc/documents`.
- **Buttons:** every icon in a button now has the same 8 px gap to its text (some had 12 or
  16 px from their own margins).
- **Profile:** saving a mobile number another account already uses now says so (409) instead
  of failing with a server error.

## Security

- The ID number changes only through `PUT /api/v1/users/me/kyc`: own record only (no id in the
  path; a `userId` in the body is ignored), 10 writes a minute, zod-checked text (4–32 letters
  or digits; objects are refused), encrypted, audited (`user.id_number_changed` /
  `user.id_number_removed`, never the number itself).
- Once checked it is read-only: an owner account pending or verified (the lock is part of the
  database update, so a verification sent at the same moment can't slip in between), or a
  verified broker. A broker's profile copy follows until the profile is verified.
- `/api/auth/me` and `/api/v1/users/me` no longer return the ID number; only the account
  itself (KYC page) and the system admin (verification queue) see it.
- The KYC route answers `Cache-Control: private, no-store`, and only its own error messages
  reach the browser; anything else is logged and replaced by a generic message.
- **Error messages:** `publicErrorMessage` now also hides the app's own plain errors when they
  look internal (environment variable names such as `JWT_SECRET`, database and network codes,
  links and connection strings, file paths, code faults). Before, a missing setting could
  have shown "JWT_SECRET is not set" to a user. Screens use `isUserFacingError` (same rules,
  plus the browser's own faults such as "Failed to fetch" or "Unexpected token '<'") in all
  ~230 places that showed a caught error, including upload failures; they show their own
  wording instead. The verification queue (it carries ID numbers) is `no-store`.
- **Sign-up and sign-in input:** emails are trimmed and lowercased before they are checked, at
  most 254 characters (64 before the @); names are trimmed (two spaces are no longer a name);
  passwords are capped at 200 characters at sign-up, sign-in and reset (bcrypt reads only 72
  bytes; the cap stops very long inputs from costing server time). Resend and forgot-password
  accept only text. The flows themselves are unchanged: same answers whether or not an
  account exists, same timing, same rate limits.
- Terms unchanged; Privacy Policy updated (all three languages) for where the ID number is
  given and who must give it. `LEGAL_UPDATED` = 2026-12-05.
