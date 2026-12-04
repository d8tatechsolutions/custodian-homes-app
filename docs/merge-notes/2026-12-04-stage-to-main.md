# Release `stage` → `dev` → `main` (2026-12-04)

One release for the client's decisions of 2026-12-03 (new roles and the 46 answers).
Merge without squashing: the commits are grouped by area so they are easy to review and
revert.

## Before you merge

- `npm ci && npm run typecheck && ./node_modules/.bin/biome check . && npx vitest run && npm run build`
  must be green (checked on `stage` before the push).
- **No migrations.** Every schema change is a new collection or an optional field with a
  default; new indexes build on first use.
- **New packages:** `pdf-lib` 1.17.1 (PDF invoices and receipts) and `qrcode` 1.5.4 (the
  authenticator QR code). No new environment variables.

## What changes for people on release day

- **Sign-up** offers Owner, Property manager, Developer or Member. Tenants, caretakers,
  custodians and agents join only by invitation.
- **Two-step sign-in is optional for everyone** (project lead's decision, later on
  2026-12-04). It was first released as required for system administrators; now no role is
  made to set it up, and anyone who has it on can turn it off in Settings → Sign-in &
  security (password and a current code needed). Terms and Privacy no longer say
  administrators must use it (all three languages).
- **Owner accounts must be verified** before anything they list goes public. Test accounts
  are set up with the script below (only after the project lead's OK).
- **Monthly invoices are automatic from January 2027** (`AUTO_INVOICES_FROM` in
  `lib/invoice-run`): the daily run makes and issues each active lease's invoice and emails
  it with a PDF. Nothing is generated automatically for December 2026.
- **Emails:** every notice that lists email now sends one (plain, in the reader's language).
  Before this, about 30 notices (deposits, rent changes, renewals, late fees, move-in) were
  in-app only.

## Daily job (`/api/v1/cron/daily`, 03:00 UTC) — new steps, in order

`rent-changes` → `lease-renewals` → `monthly-invoices` (20 s budget, continues next day) →
`late-fees` → `invoice-reminders` → `invoice-emails` (15 s budget) → `commission-clawbacks` →
`account-cleanup` → `tenant-retention`, before the existing steps.

On the Hobby plan Vercel runs cron once a day, so a big month's invoice emails go out over
several days' budgets (and right after anyone presses Generate or Issue). On a paid plan,
add an hourly cron for the same route to clear the queue faster.

## Decisions built (client answers 2026-12-03)

| Code | What |
|---|---|
| Roles | Member, Property manager (appointments, rent to manager, statements), Developer (projects, reservations, payment plans, handover), owner verification |
| PAY-1..8 | Payment ledger: part payments, receipts per payment, caretaker cash confirmed, reversals, credit, refunds |
| TEN-1/4, DEP-1..4 | Move-in hold and invoice, deposits with deductions and 7-day dispute, move-out notice |
| TEN-2/3 | Rent changes with notice and history; lease term, renewal and reminders |
| INV-1..9 | Due day, part months, automatic invoices, late fees (waivable), reminders and owner summary, brought forward, water readings, quarterly/6-monthly/yearly billing, PDF invoices and receipts with the owner's details |
| TSK-1/2/4 | Cost over 10% of the quote needs receipt + approval; tenant charges need reason + photos, 7-day dispute; provider paid needs a reference |
| BRK-1/3 | Commission taken back if the tenant leaves within 3 months (system admin can restore); owner marks paid, broker confirms |
| ACC-4/6 | Unconfirmed empty accounts removed after 30 days (reminder at 7, never without 23 days' notice); two-step sign-in |
| OPS-3 | Tenant records anonymised 7 years after the tenant left |
| Other | Text caps (names 120, titles 150, descriptions 5,000, notes 2,000); Install the app in Settings; Terms and Privacy updated (all three languages) |

## Security fixes in this release

- The property list goes only to named staff roles (brokers had been receiving it).
- An owner can approve broker commission only on a property they own or manage (any owner
  could approve any accrual by id); approvals are rate limited.

## Test accounts (shared database)

`scratchpad/test-accounts-plan.cjs` (dry run by default) marks the 8 owner accounts verified
and moves the 3 caretakers who are on no team to Member. Run with `--apply` only after the
project lead approves the listed changes.
