import { sendMarketplaceNotice, systemAdminIds } from "@/lib/broker-notify";
import { codeAmount } from "@/lib/currency";
import { ratePercent } from "@/lib/sales";

/**
 * Notices for homes for sale (client decisions 2026-12-02). Best-effort:
 * never throws. Buyers' contact details stay in the dashboard, never in an
 * email; owners' contact details are never sent to brokers or buyers.
 */

const OWNER_SALES = "/dashboard/admin/sales";
const BROKER_SALES = "/dashboard/broker?tab=sales";
const REVIEW = "/dashboard/system-admin/marketplace";

function warn(what: string, error: unknown) {
  console.warn(`[sale-notify] ${what} failed`, error instanceof Error ? error.message : "");
}

const quoted = (title: string) => `"${title}"`;

/** The automatic check found something → system admins (in-app). */
export async function notifySaleSubmitted(listing: { _id: unknown; title: string }) {
  try {
    for (const id of await systemAdminIds()) {
      await sendMarketplaceNotice(id, {
        type: "sale:listing",
        eventId: `sale:${String(listing._id)}:submitted:${Date.now()}`,
        title: `Home for sale to review: ${listing.title}`,
        body: `The automatic check sent "${listing.title}" to Custodian Homes. Please review it.`,
        localize: (t) => ({
          title: t("Home for sale to review: {title}", { title: listing.title }),
          body: t("The automatic check sent {title} to Custodian Homes. Please review it.", {
            title: quoted(listing.title),
          }),
        }),
        link: REVIEW,
        email: false,
      });
    }
  } catch (error) {
    warn("submitted", error);
  }
}

/** Outcome (automatic check or the system admin) → the owner (email + in-app). */
export async function notifySaleReviewed(
  listing: {
    _id: unknown;
    ownerId: string;
    title: string;
    status: string;
    reviewNote?: string;
  },
  options: { takenDown?: boolean } = {},
) {
  try {
    const approved = listing.status === "approved";
    const note = listing.reviewNote ? `: ${listing.reviewNote}.` : ".";
    const english = approved
      ? {
          title: `For sale: ${listing.title}`,
          body: `"${listing.title}" is now on the Marketplace for 60 days.`,
        }
      : options.takenDown
        ? {
            title: `Taken off the Marketplace: ${listing.title}`,
            body: `Custodian Homes took "${listing.title}" off the Marketplace${note} You can edit it and send it again.`,
          }
        : {
            title: `Not approved: ${listing.title}`,
            body: `"${listing.title}" was not approved${note} You can edit it and send it again.`,
          };
    await sendMarketplaceNotice(listing.ownerId, {
      type: "sale:listing",
      eventId: `sale:${String(listing._id)}:${listing.status}:${Date.now()}`,
      ...english,
      localize: (t) =>
        approved
          ? {
              title: t("For sale: {title}", { title: listing.title }),
              body: t("{title} is now on the Marketplace for 60 days.", {
                title: quoted(listing.title),
              }),
            }
          : options.takenDown
            ? {
                title: t("Taken off the Marketplace: {title}", { title: listing.title }),
                body: t(
                  "Custodian Homes took {title} off the Marketplace{note} You can edit it and send it again.",
                  { title: quoted(listing.title), note },
                ),
              }
            : {
                title: t("Not approved: {title}", { title: listing.title }),
                body: t("{title} was not approved{note} You can edit it and send it again.", {
                  title: quoted(listing.title),
                  note,
                }),
              },
      link: OWNER_SALES,
      cta: "Open homes for sale",
      email: true,
    });
  } catch (error) {
    warn("reviewed", error);
  }
}

/** New buyer enquiry → the owner, and a copy to the broker when the buyer came through them. */
export async function notifySaleEnquiry(input: {
  enquiryId: string;
  ownerId: string;
  brokerUserId?: string;
  title: string;
}) {
  try {
    await sendMarketplaceNotice(input.ownerId, {
      type: "sale:enquiry",
      eventId: `sale-enquiry:${input.enquiryId}`,
      title: `Buyer enquiry: ${input.title}`,
      body: `Someone asked about buying "${input.title}". Open Homes for sale to see their details.`,
      localize: (t) => ({
        title: t("Buyer enquiry: {title}", { title: input.title }),
        body: t("Someone asked about buying {title}. Open Homes for sale to see their details.", {
          title: quoted(input.title),
        }),
      }),
      link: `${OWNER_SALES}?tab=enquiries`,
      cta: "See the enquiry",
      email: true,
    });
    if (input.brokerUserId) {
      await sendMarketplaceNotice(input.brokerUserId, {
        type: "sale:enquiry",
        eventId: `sale-enquiry:${input.enquiryId}:broker`,
        title: `Buyer enquiry: ${input.title}`,
        body: `A buyer you sent asked about "${input.title}". Open Sales to see their details.`,
        localize: (t) => ({
          title: t("Buyer enquiry: {title}", { title: input.title }),
          body: t("A buyer you sent asked about {title}. Open Sales to see their details.", {
            title: quoted(input.title),
          }),
        }),
        link: BROKER_SALES,
        cta: "See the enquiry",
        email: true,
      });
    }
  } catch (error) {
    warn("enquiry", error);
  }
}

export type SaleRequestEvent =
  | "placed"
  | "countered"
  | "accepted"
  | "rejected"
  | "counter-accepted"
  | "counter-declined"
  | "withdrawn"
  | "ended";

/** Broker request events → whoever has to act or wants to know. */
export async function notifySaleRequestEvent(input: {
  event: SaleRequestEvent;
  requestId: string;
  ownerId: string;
  brokerUserId: string;
  brokerName: string;
  title: string;
  rateBps: number;
  note?: string;
}) {
  try {
    const rate = ratePercent(input.rateBps);
    const toOwner = ["placed", "counter-accepted", "counter-declined", "withdrawn"].includes(
      input.event,
    );
    const texts: Record<SaleRequestEvent, { title: string; body: string }> = {
      placed: {
        title: "A broker wants to sell your home",
        body: "{broker} asked to help sell {title} for {rate} of the sale price.",
      },
      countered: {
        title: "The owner proposed other terms",
        body: "The owner of {title} proposed {rate} of the sale price.",
      },
      accepted: {
        title: "You can now sell this home",
        body: "You are the broker for {title} at {rate} of the sale price. Share your link to bring buyers.",
      },
      rejected: {
        title: "Your request was not accepted",
        body: "The owner of {title} did not accept your request{note}",
      },
      "counter-accepted": {
        title: "The broker accepted your terms",
        body: "{broker} is now the broker for {title} at {rate} of the sale price.",
      },
      "counter-declined": {
        title: "The broker declined your terms",
        body: "{broker} declined {rate} for {title}.",
      },
      withdrawn: {
        title: "A broker withdrew their request",
        body: "{broker} withdrew their request for {title}.",
      },
      ended: {
        title: "You are no longer the broker",
        body: "The owner ended your role as broker for {title}.",
      },
    };
    const copy = texts[input.event];
    const values = (t?: (s: string, v?: Record<string, string | number>) => string) => ({
      broker: input.brokerName || (t ? t("A broker") : "A broker"),
      title: quoted(input.title),
      rate,
      note: input.note ? `: ${input.note}` : ".",
    });
    const fill = (s: string, v: Record<string, string>) =>
      s.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? "");
    await sendMarketplaceNotice(toOwner ? input.ownerId : input.brokerUserId, {
      type: "sale:broker",
      eventId: `sale-request:${input.requestId}:${input.event}:${Date.now()}`,
      title: copy.title,
      body: fill(copy.body, values()),
      localize: (t) => ({ title: t(copy.title), body: t(copy.body, values(t)) }),
      link: toOwner ? `${OWNER_SALES}?tab=brokers` : BROKER_SALES,
      email: true,
    });
  } catch (error) {
    warn("request", error);
  }
}

/** Sale commission events → the other side. */
export async function notifySaleCommission(input: {
  event: "owed" | "paid" | "confirmed" | "disputed" | "resolved";
  commissionId: string;
  ownerId: string;
  brokerUserId: string;
  title: string;
  amount: number;
  /** The sale's currency; missing = KES. */
  currency?: string;
}) {
  try {
    const amount = codeAmount(input.amount, input.currency);
    const toOwner = input.event === "confirmed" || input.event === "disputed";
    const texts = {
      owed: {
        title: "Sale commission recorded",
        body: "{title} was sold to your buyer. Commission of {amount} is owed to you by the owner.",
      },
      paid: {
        title: "The owner marked your commission paid",
        body: "The owner says they paid {amount} for {title}. Confirm it once you have it.",
      },
      confirmed: {
        title: "The broker confirmed payment",
        body: "The broker confirmed receiving {amount} for {title}.",
      },
      disputed: {
        title: "The broker disputed a sale commission",
        body: "The broker disputed the commission for {title}. Custodian Homes will look into it.",
      },
      resolved: {
        title: "Sale commission dispute settled",
        body: "The dispute on {title} was settled. Open Sales to see the outcome.",
      },
    } as const;
    const copy = texts[input.event];
    const values = { title: quoted(input.title), amount };
    const fill = (s: string) =>
      s.replace(/\{(\w+)\}/g, (_, k: string) => values[k as keyof typeof values] ?? "");
    const recipients =
      input.event === "resolved"
        ? [input.ownerId, input.brokerUserId]
        : [toOwner ? input.ownerId : input.brokerUserId];
    for (const userId of recipients) {
      await sendMarketplaceNotice(userId, {
        type: "sale:commission",
        eventId: `sale-commission:${input.commissionId}:${input.event}:${userId}:${Date.now()}`,
        title: copy.title,
        body: fill(copy.body),
        localize: (t) => ({ title: t(copy.title), body: t(copy.body, values) }),
        link: userId === input.ownerId ? `${OWNER_SALES}?tab=commissions` : BROKER_SALES,
        email: true,
      });
    }
    if (input.event === "disputed") {
      for (const id of await systemAdminIds()) {
        await sendMarketplaceNotice(id, {
          type: "sale:commission",
          eventId: `sale-commission:${input.commissionId}:disputed:admin:${id}:${Date.now()}`,
          title: copy.title,
          body: fill(copy.body),
          localize: (t) => ({ title: t(copy.title), body: t(copy.body, values) }),
          link: REVIEW,
          email: false,
        });
      }
    }
  } catch (error) {
    warn("commission", error);
  }
}
