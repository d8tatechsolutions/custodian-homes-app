# New accounts

For the person opening accounts and adding keys. Last checked 2026-12-11.
The keys they give you are listed in [env-keys.md](env-keys.md).

Nothing breaks while a key is missing: that feature stays off. Never put keys in chat, email
or Git; type them straight into Vercel.

| Account | Turns on | Sign up | Do it |
| --- | --- | --- | --- |
| Didit | ID checks | https://business.didit.me | Now |
| Africa's Talking | Urgent SMS | https://account.africastalking.com | Now (sender name takes days) |
| Open Exchange Rates | Hourly rates | https://openexchangerates.org/signup | Optional |
| Paystack | Card payments | https://dashboard.paystack.com/#/signup | Open now, **add no key yet** |
| Safaricom Daraja | M-Pesa, per owner | https://developer.safaricom.co.ke | Each owner |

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
