# New accounts and environment variables

For the person opening accounts and adding keys. Last checked 2026-12-11.

Nothing breaks while a key is missing: that feature stays off. Never put keys in chat, email
or Git; type them straight into Vercel.

| Account | Turns on | Sign up | Do it |
| --- | --- | --- | --- |
| Didit | ID checks | https://business.didit.me | Now |
| Africa's Talking | Urgent SMS | https://account.africastalking.com | Now (sender name takes days) |
| Open Exchange Rates | Hourly rates | https://openexchangerates.org/signup | Optional |
| Paystack | Card payments | https://dashboard.paystack.com/#/signup | Open now, **add no key yet** |
| Safaricom Daraja | M-Pesa, per owner | https://developer.safaricom.co.ke | Each owner |

## The variables

```bash
# Didit: ID checks (all three, or it stays off)
DIDIT_API_KEY=
DIDIT_WORKFLOW_ID=
DIDIT_WEBHOOK_SECRET=

# Africa's Talking: SMS
AT_USERNAME=
AT_API_KEY=
AT_SENDER_ID=              # only once the networks approve the name

# Open Exchange Rates: hourly rates
OPENEXCHANGERATES_APP_ID=

# M-Pesa: our own secret, no account needed. Make it with: openssl rand -hex 32
MPESA_CALLBACK_SECRET=

# Paystack: DO NOT ADD YET (see below)
# PAYSTACK_SECRET_KEY=
# PAYSTACK_CURRENCIES=KES
```

## Steps

**Didit.** Create the organisation. Create an ID verification workflow and copy its id. Copy
the API key. Add a webhook for `https://www.custodianhomes.co.ke/api/v1/identity/webhook` and
copy its signing secret. Live checks may need paid credit. Docs: https://docs.didit.me

**Africa's Talking.** Create a live app (not the sandbox), copy its username and API key, top
up, then apply for a sender name such as CUSTODIAN with the business registration papers.
Sender name help:
https://help.africastalking.com/en/articles/407085-how-do-i-set-up-my-sender-id-in-kenya-or-uganda

**Open Exchange Rates.** Sign up and copy the App ID. The free plan covers 1,000 requests a
month with hourly rates in US dollars, which is enough: the app asks at most once an hour
(about 720 a month).

**Paystack.** Register the business with its papers, KRA PIN, director's ID and bank account.
Requirements: https://support.paystack.com/en/articles/2123906. Later, its webhook is
`https://www.custodianhomes.co.ke/api/v1/payments/paystack/webhook`. **Add no key yet:** the
code refuses live keys, and with a test key anyone could mark a real bill as paid with a
pretend card. When the account is approved, the developers switch live keys on first. Ask
Paystack whether the account can take US dollars.

**M-Pesa.** No key goes in Vercel. Each owner who wants M-Pesa enters their own paybill or
till details (shortcode, consumer key, consumer secret, passkey) in their payment settings.

## Adding them in Vercel

1. Open https://vercel.com/team-355f/custodian-homes-app/settings/environment-variables
2. Add each variable for **Production** only. Preview uses the same database as live, so test
   keys there would change real records.
3. Mark keys as Sensitive.
4. Redeploy. A new variable does nothing until the next deployment.
