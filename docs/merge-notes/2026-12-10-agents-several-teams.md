# Stage → dev, 2026-12-10: agents on several owners' teams; Kenya and Somalia limit removed

Approved by the client on 2026-12-10. It builds on what is already there; nothing about rent,
invoices, payments or commissions changed.

## Decisions (client, 2026-12-10)

| Topic | Decision |
| --- | --- |
| Who | Only agents (caretaker with the Agent title) may be on several owners' teams. Caretakers, custodians and CRM sales staff keep one team. **This changes the 2026-11-29 decision ("one owner's team at a time") for agents only.** |
| Privileges | Each owner sets the agent's 12 privileges for their own team. They apply only on that owner's properties (and the properties that owner runs as an appointed manager) |
| What owners see | Nothing about the agent's other owners |
| Agent dashboard | Everything together, labelled with the owner, with an owner filter (Portfolio) |
| Leaving | The agent leaves one chosen team; the others stay. Open tasks there follow the owner-fallback rule |
| Limits (defaults) | No limit on the number of owners. An agent on 2 or more teams can't lose the Agent title, and can't be given a CRM sales title |
| Managers | Keep their own service providers, task categories and remittances (no change) |

## What changed

- `lib/team-privileges` (new): `maySeveralTeams`, `getTeamOwnerIds`, `teamPropertyIds`,
  `caretakerPrivilegesOn`, `teamPrivilegesFor`, `keepCurrentTeamPrivileges`, `setTeamPrivileges`.
  - On one team, `User.privileges` holds the switches (as before).
  - On several teams, each `TeamMembership.privileges` holds that owner's switches;
    `User.privileges` holds the union and only decides which buttons show. Access is still
    checked per property through `ManagementAssignment`.
- Team requests and accepting (`lib/team-membership`): an agent may accept a second owner's
  request; their current switches are first written onto their existing team place.
- Leaving (`lib/team-leave`, `POST /api/v1/team/leave` with `{ ownerId }`): ends only that
  owner's assignments; the title stays while other teams remain.
- Privileges route: saves the switches of the acting owner's team only, and syncs only that
  owner's properties.
- Staff lists and scoping: caretakers now match `ownerId: { $in: managedOwnerIds }` (every
  owner of their assigned properties) in applications, move requests, search, leads,
  listings, announcements, complaints, documents, tasks, tenants and maintenance. This also
  fixes staff on a manager's team who work across several owners. Creating a lead, notice or
  document without a property asks for one when the person has several owners.
- Adding a property as an agent on several teams asks which owner it belongs to; that owner
  must have given "Add properties".
- Screens: the team card lists every team with its own Leave button; the Portfolio has an
  owner filter and an owner label on each property.
- Kiswahili and Somali for every new string.

## Database step (shared database)

The old unique index `{ memberUserId: 1 }` (active places) must be dropped so a second team
place can exist. Run once: `npm run migrate:team-membership-index` (dry run), then
`-- --apply`. It creates `ownerId_1_memberUserId_1_active` and drops the old index; it stops if
any owner/person pair has two active places. Until it runs, a second accept is refused with
"already on another owner's team" (nothing breaks).

Run it on 2026-12-10 before the test, and **again right after promoting**: the code still
deployed before this release declares the old index, and Mongoose recreates it on a cold
start (seen during the test). Once dev and live run this release nothing recreates it.

## Checked with real data (2026-12-10)

TEST accounts on the shared database (two owners, an agent, a plain caretaker), through the
app's API on a production build: 30 of 30 checks passed. Each owner's switches apply only on
their own property (A: tenants and tasks; B: invoices), each owner sees only their own
switches, a plain caretaker can't join a second team (409), the title can't be removed (409),
leaving needs a chosen team (400), leaving owner B returns the open task to owner B and keeps
team A, the title and A's switches. Adding a property needs a chosen owner (400), refuses an
owner who isn't theirs (403) and lands in the chosen owner's portfolio. Screens checked at
390px and 1280px in English, Kiswahili and Somali: team card, leave dialog, portfolio owner
filter and labels, owner choice in Add property; no sideways scroll, no console errors. All
test data deleted (scan: 0).

## Kenya and Somalia limit removed (project lead, 2026-12-10)

The launch-country rule from the CRM release is gone.

- Sign-up: Owner, Property manager, Developer and Broker accounts no longer need a +254 or
  +252 mobile; broker invites neither. The "Coming soon to your country" box and its
  "Notify me" form are removed (`ComingSoonNotice`, `POST /api/v1/launch`, model
  `LaunchInterest`). `GET /api/v1/launch` only gives the visitor's dial code for the form.
- Homes: properties, homes for sale, broker listings and projects can be in any of the 12
  countries of the phone list (`lib/home-countries`, which replaces `lib/launch-countries`).
  The Country pickers list all 12; names in Kiswahili and Somali. Older records without a
  country still read as Kenya.
- Not changed: prices are still entered and shown in KES (FX display stays behind its flag),
  and the Terms and Privacy Policy still follow Kenyan law.
- The `launchinterests` collection keeps the emails people left with "Notify me". Nothing
  reads it any more; keeping or deleting it is the project lead's call.

## Seen, not changed (pre-existing)

- The v1 task route (`POST /api/v1/tasks`) does not check that the person a task is given to
  works on that property. Not changed: who may be given a task is a client rule.

## Known limits

- Tasks & Maintenance v2 catalogue (`catalogOwnerId`) uses the agent's first owner. v2 is off
  in production.
