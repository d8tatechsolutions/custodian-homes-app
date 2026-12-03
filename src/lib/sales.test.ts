import { describe, expect, it } from "vitest";
import {
  allowedCommissionMove,
  isSaleLive,
  ratePercent,
  type SaleListingDoc,
  saleCommissionAmount,
  saleListingFields,
  saleRate,
  saleSearchPattern,
  saleSubmissionProblems,
  toBrokerSaleListing,
  toOwnerSaleListing,
  toPublicSaleListing,
} from "@/lib/sales";

const UPLOAD = "https://utfs.io/f/abc.jpg";

function doc(over: Partial<SaleListingDoc> = {}): SaleListingDoc {
  return {
    _id: "s1",
    ownerId: "owner-1",
    propertyId: "p1",
    unitId: "",
    title: "Four-bedroom house in Karen",
    description: "Quiet street",
    propertyType: "House",
    county: "Nairobi",
    area: "Karen",
    price: 25_000_000,
    bedrooms: 4,
    bathrooms: 3,
    sizeSqm: 300,
    amenities: ["Garden"],
    photos: [{ url: UPLOAD, key: "" }],
    status: "approved",
    expiresAt: new Date(Date.now() + 86_400_000),
    reviewNote: "private note",
    broker: {
      userId: "broker-1",
      rateBps: 300,
      shareCode: "ks-secret",
      requestId: "r1",
      approvedAt: new Date(),
    },
    ...over,
  };
}

describe("sale commission", () => {
  it("is rate × final price, rounded to the shilling", () => {
    expect(saleCommissionAmount(25_000_000, 300)).toBe(750_000);
    expect(saleCommissionAmount(1_234_567, 250)).toBe(30_864);
    expect(saleCommissionAmount(0, 300)).toBe(0);
    expect(saleCommissionAmount(1_000_000, 0)).toBe(0);
  });

  it("needs a rate above 0 and at most 100%", () => {
    expect(saleRate.safeParse(0).success).toBe(false);
    expect(saleRate.safeParse(10001).success).toBe(false);
    expect(saleRate.safeParse(300).success).toBe(true);
    expect(ratePercent(250)).toBe("2.5%");
    expect(ratePercent(300)).toBe("3%");
  });

  it("moves only along the agreed steps, by the right side", () => {
    expect(allowedCommissionMove("owed", "mark_paid", "owner")).toBe(true);
    expect(allowedCommissionMove("owed", "mark_paid", "broker")).toBe(false);
    expect(allowedCommissionMove("paid", "confirm", "broker")).toBe(true);
    expect(allowedCommissionMove("paid", "confirm", "owner")).toBe(false);
    expect(allowedCommissionMove("owed", "confirm", "broker")).toBe(false);
    expect(allowedCommissionMove("owed", "dispute", "broker")).toBe(true);
    expect(allowedCommissionMove("confirmed", "dispute", "broker")).toBe(false);
    expect(allowedCommissionMove("disputed", "resolve", "system-admin")).toBe(true);
    expect(allowedCommissionMove("disputed", "resolve", "owner")).toBe(false);
    expect(allowedCommissionMove("owed", "resolve", "system-admin")).toBe(false);
  });
});

describe("sale listing rules", () => {
  it("lists what blocks review (3 photos, title, price, county, area)", () => {
    expect(saleSubmissionProblems(doc())).toEqual(["Add at least 3 photos"]);
    expect(
      saleSubmissionProblems(
        doc({ photos: [1, 2, 3].map((i) => ({ url: `${UPLOAD}?${i}`, key: "" })), county: "" }),
      ),
    ).toEqual(["Enter the county"]);
  });

  it("is live only when approved and not past its date", () => {
    expect(isSaleLive(doc())).toBe(true);
    expect(isSaleLive(doc({ expiresAt: new Date(Date.now() - 1000) }))).toBe(false);
    expect(isSaleLive(doc({ status: "submitted" }))).toBe(false);
    expect(isSaleLive(doc({ status: "sold" }))).toBe(false);
  });

  it("accepts only uploaded (or site) photos", () => {
    const base = { title: "Home", county: "Nairobi", area: "Karen", price: 1 };
    expect(
      saleListingFields.safeParse({ ...base, photos: [{ url: "https://evil.example/x.jpg" }] })
        .success,
    ).toBe(false);
    expect(saleListingFields.safeParse({ ...base, photos: [{ url: UPLOAD }] }).success).toBe(true);
  });

  it("escapes search text and caps it at 100 characters", () => {
    const re = saleSearchPattern("a.b(c)") as RegExp;
    expect(re.test("a.b(c)")).toBe(true);
    expect(re.test("axb c")).toBe(false);
    expect(saleSearchPattern("  ")).toBeNull();
    expect((saleSearchPattern("x".repeat(150)) as RegExp).source.length).toBe(100);
  });
});

describe("projections", () => {
  it("public view hides the owner, review notes, the broker's rate and share code", () => {
    const pub = toPublicSaleListing(doc(), { brokerName: "Acme Realty" });
    const text = JSON.stringify(pub);
    expect(text).not.toContain("owner-1");
    expect(text).not.toContain("private note");
    expect(text).not.toContain("ks-secret");
    expect(text).not.toContain("broker-1");
    expect(pub.listedBy).toBe("Acme Realty");
    expect(pub.wholeProperty).toBe(true);
  });

  it("broker view gives the share link only to the broker selling it", () => {
    expect(toBrokerSaleListing(doc(), "broker-1").shareUrl).toBe(
      "/marketplace/sale/s1?ref=ks-secret",
    );
    const other = toBrokerSaleListing(doc(), "broker-2");
    expect(other.shareUrl).toBeNull();
    expect(other.rateBps).toBe(0);
    expect(other.hasBroker).toBe(true);
  });

  it("owner view shows a lapsed listing as expired", () => {
    expect(toOwnerSaleListing(doc({ expiresAt: new Date(Date.now() - 1000) })).status).toBe(
      "expired",
    );
  });
});
