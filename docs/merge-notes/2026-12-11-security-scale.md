# Security, scale, photo check and role tools (2026-12-11)

Approved by the client on 2026-12-11. No change to rent, payments, permissions or task rules.

## What changed

- **Copied photos:** the listing check now finds a photo that was cropped, flipped, filtered,
  re-saved or given a border, and looks it up through an index so it stays quick with millions
  of photos. Weakest on photos turned a little or cropped oddly by about a third.
- **Sign-in checks:** a token from before a password reset, or from a disabled account, is now
  refused by every route (some only checked the signature).
- **Account alerts:** new device, repeated wrong passwords, and changes to password, phone,
  two-step sign-in or payment details. Always emailed.
- **Write limits:** per account when signed in, per IP otherwise.
- **Old reset links** stored unhashed no longer work.
- **A phone changed later** no longer links someone to tenancies under that number.
- **Property photo uploads** are limited to owners, custodians, caretakers and agents.
- **Country:** taken from the checked ID, else from the phone. Reviewers see a note when the
  ID's country and the connection's differ.
- **Property managers:** all owners' statements on one page, and emailed once a month.
- **Developers:** expected income from agreed instalments; a progress bar for buyers.
- **Agents and caretakers:** a Today card and a calendar of visits.
- **Tenants:** a reminder before the lease ends; up to 3 photos on a complaint.
- **Speed:** Find a Home's vacant units are paged in the database; public pages are served
  from the edge while they refresh.

- **Sign-in limits (approved 2026-12-11):** per IP is now 60 sign-ins and 30 sign-ups in 15
  minutes, because mobile networks share addresses. Per-account limits are unchanged.
- **Live homes of unverified owners (approved 2026-12-11):** a change to the name, location,
  description or photos runs the listing check, as for everyone else.
- **Invited accounts (approved 2026-12-11):** signing up with an invited email keeps nothing
  typed; the inbox gets the invitation again and the password is set after opening it.

## Data

- New fields: `User.knownDevices`, `User.phoneChangedAt`, `User.identityCheck.country`,
  `IdentityCheck.startedFrom`, `Complaint.photos`.
- Property index `{status, published, createdAt}` replaces `{status, published}`.

## Needs the project lead

- Nothing to set before release. Optional services stay off until their keys are set.
