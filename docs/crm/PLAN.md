# Developer Sales System (CRM): build plan

Approved by the client 2026-12-10: the proposal "Developer Sales System (CRM): proposal for
approval" (all 6 phases, every bracketed suggestion), plus the extras and the launch-country
rule below. **Release rule (user, 2026-12-10): build everything on `stage`; no partial pushes.
One push stage → dev → live when every box below is ticked.**

## Rules (client decisions, do not change without approval)

Project settings (per project, defaults in brackets) live in `Development.sales`:

| Setting | Default |
| --- | --- |
| Hold length | 48 hours; expires by time on read (no job needed) |
| Booking-to-agreement timer | 30 days after the booking deposit, then flagged to developer + finance (never auto-cancelled) |
| Sold | when the signed sale agreement is recorded |
| Discounts | developer approves every discount above 0% |
| Cancellation | refund / forfeit / fee set by the developer per project |
| Lead credit | 90 days for the staff member or broker who registered the buyer |
| Lead alert | 24 hours without contact (daily job) |
| Commission steps | half at booking, half when 50% of the price is paid |
| Late penalties | off; developer may switch on per project |
| Defects Liability Period | 6 months; urgent 48 h, normal 14 days |

- Money: buyers pay the developer directly; the platform records it, never holds it.
- Revised payment schedule: proposed by finance or sales, approved by the developer; the old
  schedule is kept as history; amounts paid stay.
- Mortgage / bank / SACCO: lender + type; Application → Offer letter received → Undertaking
  issued → Disbursements (amount + date, posted as payments by finance) → Fully disbursed;
  documents per step.
- Commission clawback: the developer decides per case (reclaim from next payouts, or keep);
  audited.
- Commission split: in-house staff + at most one broker (one broker per unit stays); the
  developer sets the shares, which add up to 100%.
- Lead score Hot / Warm / Cold: automatic from facts (site visit attended, budget confirmed,
  deposit ready, recent contact), the agent may override.
- Cross-project: everyone on the team sees "Also in <project> · <stage> · <agent>"; only the
  developer and finance see other projects' notes and payments.
- Allocation buckets: Landowner, Partner, Bulk buyer (each with a named party); such units
  can't be held or sold; the developer can release a unit back to sale (audited).
- Site visits: pick-up place and time, map pin sent to the buyer, group trips, attended /
  no-show, a follow-up task for the agent the next morning.
- Conveyancing: Drafting → Sent to buyer → Executed → Stamp duty paid → Registration in
  progress → Registered.
- Snag sign-off: keys can't be marked handed over while snags are open, unless the developer
  overrides with a reason (audited).
- Defects after handover: logged by the buyer with photos, fixed through the Service
  providers list (no contractor accounts), with SLA timers.
- Service charge: an information page + documents shown to the project's buyers once the
  project is complete (no service-charge billing).
- Team titles on the developer's team: Sales agent, Front desk, Finance, each with switchable
  permissions (caretaker-role accounts with `staffTitle`).
- Identity: Didit for developers, owners, managers, brokers and buyers (tenants optional per
  owner). Built fully; switched off until the client's Didit keys are set.
- Outside services are built switched off until their keys exist. Bulk email uses info@ in
  small batches for now.
- Launch countries: Owner, Property manager, Developer and Broker sign-up need a +254 or +252
  mobile; others see "Coming soon to your country" with "Notify me". Members sign up from
  anywhere; anyone browses. Properties, homes for sale and projects only in Kenya or Somalia.
- HR is out of scope.

## Architecture

- Libraries in `src/lib/crm/*`, models in `src/models/crm/*`, routes under `/api/v1/crm/*`.
- One actor resolver (`lib/crm/actor`) for every route: developer (owner of the project),
  team staff with a sales title and their permissions, or a project broker. Every query is
  scoped to the developer; brokers see only their own clients.
- Units for sale stay `DevelopmentUnit` (no double-selling: unique `unitId`; every state
  change is a conditional update). Bookings stay `Reservation`, extended.
- Every money change and approval goes through `recordAudit`.
- Everything is translated (en / sw / so) and works at 390px.

## Progress

- [ ] 0 Foundation: actor + permissions, staff titles, project sales settings, launch countries
- [ ] 1 Projects and stock: zones, project tabs, unit grid, typology, price list + discount
      approval, holds, bookings, blocked / withheld, allocation buckets, booking timer
- [ ] 2 Leads and marketing: capture, duplicates by phone, round-robin, stages, tags, score,
      alerts, credit, campaigns + tracked links, cross-project badge, site visits
- [ ] 3 Clients, documents, identity: client files, checklist, offer letter / schedule PDFs,
      conveyancing tracker, Didit everywhere
- [ ] 4 Money: plan types, revised schedules, mortgage tracking, receipts, credit / debit
      notes, statements, reminders / demand notes, cashflow, arrears, accounts, period close,
      Excel export, commission steps / advances / clawback / splits
- [ ] 5 Office and messages: meetings, lobby, sales tasks + approvals, bulk email / SMS
- [ ] 6 Buyers, handover, reports: buyer page, snag sign-off, handover, defects + SLA, service
      charge info, reports, import
- [ ] Release: full checks, merge notes, AGENTS.md, one push stage → dev → live
