# ENV keys

New environment variables. How to get each one: [new-accounts.md](new-accounts.md).

Nothing breaks while a key is missing: that feature stays off. Never put keys in chat, email
or Git; type them straight into Vercel.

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

# Paystack: DO NOT ADD YET (see new-accounts.md)
# PAYSTACK_SECRET_KEY=
# PAYSTACK_CURRENCIES=KES
```

## Adding them in Vercel

1. Open https://vercel.com/team-355f/custodian-homes-app/settings/environment-variables
2. Add each variable for **Production** only. Preview uses the same database as live, so test
   keys there would change real records.
3. Mark keys as Sensitive.
4. Redeploy. A new variable does nothing until the next deployment.
