import { describe, expect, it } from "vitest";
import {
  hasEmail,
  hasLink,
  hasPhoneNumber,
  hasSocialContact,
  isListerVisible,
  namePattern,
  nameProblems,
  namesOtherPlatform,
  normalizeName,
  phoneKey,
  reasonText,
  samePlace,
  textAndNameReasons,
  textProblems,
  uniqueReasons,
} from "./rules";

describe("phone numbers", () => {
  it.each([
    "Call 0712345678",
    "Call 0712 345 678 to view",
    "Call 0712-345-678",
    "Reach us on +254 712 345 678",
    "+254712345678",
    "254712345678",
    "tel: 712 345 678",
    "Landline 020 123 4567",
    "Somali line +252 61 234 5678",
    "061 234 5678",
    "Rent 25000 0712 345 678",
    "O712 345 678",
    "07I2345678",
    "zero seven one two three four five six seven eight",
    "sifuri saba moja mbili tatu nne tano sita saba nane",
    "eber toddoba kow laba saddex afar shan lix toddoba siddeed",
    "07 one two 345 678",
  ])("finds %s", (text) => {
    expect(hasPhoneNumber(text)).toBe(true);
  });

  it.each([
    "Rent KES 25,000 per month",
    "KES 3,200,000 asking price",
    "KES 25000-45000 depending on the floor",
    "Price 3200000",
    "Plot 50x100, 2 bedrooms, 1 bathroom",
    "Built in 2019, renovated 2024",
    "Nairobi 00100",
    "Size 1200 sqm on 0.5 acres",
    "Units A1-A12 and B1-B12",
    "Two bedrooms, one bathroom, three balconies",
    "Available from 01/05/2026",
    "Floor 3 of 12, unit 4",
    "120000",
    "Deposit 2 months, rent 45000, service charge 3000",
  ])("does not flag %s", (text) => {
    expect(hasPhoneNumber(text)).toBe(false);
  });
});

describe("emails", () => {
  it.each([
    "write to jane.doe@example.com",
    "JANE@EXAMPLE.CO.KE",
    "jane (at) example (dot) com",
    "jane at gmail dot com",
    "my gmail is janedoe",
    "Yahoo: janedoe",
    "outlook.com account",
  ])("finds %s", (text) => {
    expect(hasEmail(text)).toBe(true);
  });

  it.each([
    "Located @ Kilimani. Spacious rooms",
    "Beautiful outlook over the city",
    "Great views at night",
    "Near the mall at Westlands",
  ])("does not flag %s", (text) => {
    expect(hasEmail(text)).toBe(false);
  });
});

describe("links", () => {
  it.each([
    "See https://example.com/listing",
    "www.example.co.ke",
    "visit example.com for more",
    "mysite.co.ke",
    "homes.africa",
    "Book on WWW . example",
  ])("finds %s", (text) => {
    expect(hasLink(text)).toBe(true);
  });

  it.each([
    "Spacious.House with a garden",
    "Near Ngong Rd. Co-op Bank is close",
    "e.g. a gym, a pool and parking",
    "Three bedrooms.Estate is gated",
    "Close to St. Austin's",
  ])("does not flag %s", (text) => {
    expect(hasLink(text)).toBe(false);
  });
});

describe("social contacts", () => {
  it.each([
    "WhatsApp me",
    "Whats app for viewing",
    "wa.me/254712345678",
    "Follow us on Instagram",
    "DM on facebook",
    "Telegram @homeske",
    "ask @janedoe_homes",
  ])("finds %s", (text) => {
    expect(hasSocialContact(text)).toBe(true);
  });

  it.each([
    "Strong mobile signal and fibre",
    "Snap up this home",
    "In my opinion the best estate",
    "Quiet neighbourhood",
  ])("does not flag %s", (text) => {
    expect(hasSocialContact(text)).toBe(false);
  });
});

describe("other property websites", () => {
  it.each([
    "Also on BuyRentKenya",
    "listed on property24",
    "see Jiji",
    "Facebook Marketplace post",
    "Kenya Property Centre",
  ])("finds %s", (text) => {
    expect(namesOtherPlatform(text)).toBe(true);
  });

  it("allows Airbnb as a way of letting", () => {
    expect(namesOtherPlatform("Airbnb-ready furnished studio")).toBe(false);
  });
});

describe("name rules", () => {
  it.each([
    ["Sunrise Apartments", []],
    ["KMA Towers", []],
    ["GA · Kwa Derango", []],
    ["Block B, Kilimani Heights", []],
    ["Mwangaza Court Phase 2", []],
    ["Nyumba ya Amani", []],
    ["Café Résidence", []],
    ["SUNRISE APARTMENTS", ["name_caps"]],
    ["Sunrise 🌅 Apartments", ["name_emoji"]],
    ["Sunrise ★ Apartments", ["name_emoji"]],
    ["Sunrise Apartments!!", ["name_symbols"]],
    ["Wow! Great!", ["name_symbols"]],
    ["Cheap 2 bedroom in Kilimani", ["name_shouting"]],
    ["URGENT sale", ["name_shouting"]],
    ["Nyumba bei nafuu", ["name_shouting"]],
    ["B3", ["name_too_short"]],
  ])("%s → %j", (name, expected) => {
    expect(nameProblems(name)).toEqual(expected);
  });
});

describe("textAndNameReasons", () => {
  it("reports each problem once per field", () => {
    const reasons = textAndNameReasons({
      name: "CALL 0712345678 NOW",
      description: "WhatsApp 0712345678 or email a@b.com",
      area: "Kilimani",
    });
    expect(reasons).toEqual(
      expect.arrayContaining([
        { code: "name_caps", field: "name" },
        { code: "contact_phone", field: "name" },
        { code: "contact_phone", field: "description" },
        { code: "contact_email", field: "description" },
        { code: "contact_social", field: "description" },
      ]),
    );
    expect(reasons.filter((r) => r.field === "area")).toEqual([]);
  });

  it("finds nothing in a clean listing", () => {
    expect(
      textAndNameReasons({
        name: "Sunrise Apartments",
        description:
          "Spacious 3 bedroom apartment with a balcony, borehole water and 24-hour security. Rent KES 45,000, deposit 2 months.",
        area: "Kilimani",
        location: "Kilimani, Nairobi",
      }),
    ).toEqual([]);
  });

  it("ignores empty text", () => {
    expect(textProblems("   ")).toEqual([]);
  });
});

describe("same-home helpers", () => {
  it("normalizes names", () => {
    expect(normalizeName("  Sunrise-Apartments, Block A! ")).toBe("sunrise apartments block a");
    expect(normalizeName("Café Résidence")).toBe("cafe residence");
  });

  it("matches places by whole words", () => {
    expect(samePlace("Kilimani", "Kilimani, Nairobi")).toBe(true);
    expect(samePlace("kilimani", "KILIMANI")).toBe(true);
    expect(samePlace("Kili", "Kilimani, Nairobi")).toBe(false);
    expect(samePlace("Westlands", "Kilimani, Nairobi")).toBe(false);
    expect(samePlace("", "Kilimani")).toBe(false);
  });

  it("keys phones on the last 9 digits", () => {
    expect(phoneKey("+254 712 345 678")).toBe("712345678");
    expect(phoneKey("0712345678")).toBe("712345678");
    expect(phoneKey("123")).toBe("");
  });

  it("builds a pattern that ignores punctuation and case", () => {
    const pattern = namePattern("Sunrise Apartments") as RegExp;
    expect(pattern.test("SUNRISE  apartments")).toBe(true);
    expect(pattern.test("Sunrise-Apartments.")).toBe(true);
    expect(pattern.test("Sunrise Apartments Block B")).toBe(false);
    expect(namePattern("!!!")).toBeNull();
  });

  it("escapes regex characters in names", () => {
    const pattern = namePattern("A+ Homes (Phase 1)") as RegExp;
    expect(pattern.test("a homes phase 1")).toBe(true);
    expect(pattern.test("aaaa homes phase 1")).toBe(false);
  });
});

describe("wording and visibility", () => {
  it("describes reasons", () => {
    expect(reasonText({ code: "contact_phone", field: "description" })).toBe(
      "Description: has a phone number",
    );
    expect(reasonText({ code: "duplicate_photo", count: 2 })).toBe(
      "2 photos match photos on another home",
    );
    expect(reasonText({ code: "duplicate_photo", count: 1 })).toBe(
      "1 photo matches a photo on another home",
    );
    expect(reasonText({ code: "same_home" })).toBe("This home may already be listed");
  });

  it("hides fraud findings from the lister", () => {
    expect(isListerVisible({ code: "contact_phone" })).toBe(true);
    expect(isListerVisible({ code: "repeated_photo" })).toBe(true);
    expect(isListerVisible({ code: "duplicate_photo" })).toBe(false);
    expect(isListerVisible({ code: "same_home" })).toBe(false);
    expect(isListerVisible({ code: "photo_unreadable" })).toBe(false);
    expect(isListerVisible({ code: "previously_rejected" })).toBe(false);
    expect(isListerVisible({ code: "check_failed" })).toBe(false);
  });

  it("keeps one reason per code and field", () => {
    expect(
      uniqueReasons([
        { code: "contact_phone", field: "name" },
        { code: "contact_phone", field: "name" },
        { code: "contact_phone", field: "description" },
      ]),
    ).toHaveLength(2);
  });
});
