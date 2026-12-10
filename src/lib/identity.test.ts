import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { canonicalJson, documentOf, mapDiditStatus, verifyWebhook } from "@/lib/identity";

const SECRET = "test-secret";
const headers = (values: Record<string, string>) => ({
  get: (name: string) => values[name.toLowerCase()] ?? null,
});

describe("Didit identity checks", () => {
  it("maps Didit's status words", () => {
    expect(mapDiditStatus("Approved")).toBe("verified");
    expect(mapDiditStatus("Declined")).toBe("failed");
    expect(mapDiditStatus("In Review")).toBe("in_review");
    expect(mapDiditStatus("Kyc Expired")).toBe("expired");
    expect(mapDiditStatus("In Progress")).toBeNull();
  });

  it("writes canonical JSON with sorted keys at every level", () => {
    expect(canonicalJson({ b: 1, a: { d: [2, { z: 1, y: "é" }], c: null } })).toBe(
      '{"a":{"c":null,"d":[2,{"y":"é","z":1}]},"b":1}',
    );
  });

  it("accepts a correct V2 or raw signature within 5 minutes, and nothing else", () => {
    const body = JSON.stringify({ status: "Approved", session_id: "s1" }, null, 2);
    const v2 = createHmac("sha256", SECRET)
      .update(canonicalJson(JSON.parse(body)))
      .digest("hex");
    const raw = createHmac("sha256", SECRET).update(body).digest("hex");
    const now = 1_800_000_000;
    const ts = String(now - 10);
    expect(
      verifyWebhook({
        rawBody: body,
        headers: headers({ "x-signature-v2": v2, "x-timestamp": ts }),
        secret: SECRET,
        nowSeconds: now,
      }),
    ).toBe(true);
    expect(
      verifyWebhook({
        rawBody: body,
        headers: headers({ "x-signature": raw, "x-timestamp": ts }),
        secret: SECRET,
        nowSeconds: now,
      }),
    ).toBe(true);
    expect(
      verifyWebhook({
        rawBody: body,
        headers: headers({ "x-signature-v2": v2, "x-timestamp": String(now - 400) }),
        secret: SECRET,
        nowSeconds: now,
      }),
    ).toBe(false);
    expect(
      verifyWebhook({
        rawBody: body,
        headers: headers({ "x-signature-v2": v2.replace(/.$/, "0"), "x-timestamp": ts }),
        secret: SECRET,
        nowSeconds: now,
      }),
    ).toBe(v2.endsWith("0"));
    expect(
      verifyWebhook({
        rawBody: body,
        headers: headers({ "x-signature-v2": v2, "x-timestamp": ts }),
        secret: "other",
        nowSeconds: now,
      }),
    ).toBe(false);
  });

  it("keeps only the document type, country, last 4 and a hash", () => {
    const doc = documentOf({
      id_verifications: [
        { document_type: "Identity Card", document_number: "12-345 678", issuing_state: "KEN" },
      ],
    });
    expect(doc).toMatchObject({
      documentType: "Identity Card",
      documentCountry: "KEN",
      last4: "5678",
    });
    expect(doc?.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(documentOf({})).toBeNull();
  });
});
