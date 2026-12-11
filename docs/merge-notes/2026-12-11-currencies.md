# Stage → dev, 2026-12-11: currencies

Every bill, payment and listing now carries its currency, and the two team rules (one owner
per person, several for agents) live together in the database index. Approved by the client
on 2026-12-11.

## Decisions (client, 2026-12-11)

| Topic | Decision |
| --- | --- |
| Where prices show | A property bills in its own currency, and visitors also see prices in theirs (≈, at today's rate) |
| Existing records | Properties, leases and invoices stay in KES. The owner can switch later, from the next invoice |
| New properties | The country's currency (Somalia: USD), or USD |
| Paying | Card (Paystack) charges the bill's currency where it can. M-Pesa, and anything else, charges KES at the rate shown before paying, which is then fixed on the receipt |
| Totals | Each currency apart, never mixed |
| Rates | Open Exchange Rates hourly once `OPENEXCHANGERATES_APP_ID` is set; until then the free daily rate. A second source checks them |

## What changed

- **Rates:** `lib/fx-rates` (stored snapshots), `/api/v1/fx/rates`.
- **Money:** `currency` on properties, leases, invoices, payments, credit, deposits,
  remittances, commission and listings. Missing = KES.
- **Paying:** `lib/payments/checkout-fx`. The tenant confirms the amount; a rate that moved is
  shown again before charging. `PAYSTACK_CURRENCIES` lists what the Paystack account takes.
- **Switching a property's currency:** Edit property → Billing currency → Change. Prices, rents,
  fees, adverts and running leases convert in one database transaction.
- **Visitors:** a currency picker in the footer bar (`ch-currency` cookie). Until someone
  chooses, the country they connect from decides. It never changes what is billed.
- **Max-price filters** compare in the visitor's currency. On Find a Home, the top of the price
  slider now means no limit (it hid every home above KES 250,000).
- **Rounding:** late fees and sale commission round to cents in USD, whole shillings in KES.

## Stays in KES

Task costs, the developer sales system (CRM) and public development pages, and fixed-amount
broker agreements (KES or USD, as before).

## Environment (project lead)

Optional: `OPENEXCHANGERATES_APP_ID`, `PAYSTACK_CURRENCIES` (default `KES`). Nothing breaks
without them.
