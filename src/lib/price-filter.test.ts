/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";

const getRates = vi.hoisted(() => vi.fn());
vi.mock("@/lib/fx-rates", () => ({ getRates }));

import { maxPriceCondition } from "@/lib/price-filter";

beforeEach(() => {
  getRates.mockReset();
});

describe("max price across currencies", () => {
  it("compares each price with the limit in its own currency", async () => {
    getRates.mockResolvedValue({ rates: { USD: 1, KES: 125 } });
    const { $or } = await maxPriceCondition(50_000, "KES");
    expect($or).toContainEqual({ currency: { $in: ["KES", null] }, price: { $lte: 50_000 } });
    expect($or).toContainEqual({ currency: "USD", price: { $lte: 400 } });
    // No rate known for this one: kept rather than hidden.
    expect($or).toContainEqual({ currency: "UGX" });
  });

  it("still filters the same currency when rates are down", async () => {
    getRates.mockRejectedValue(new Error("down"));
    const { $or } = await maxPriceCondition(300, "USD");
    expect($or).toContainEqual({ currency: "USD", price: { $lte: 300 } });
    expect($or).toContainEqual({ currency: { $in: ["KES", null] } });
  });

  it("treats an unknown currency as KES", async () => {
    getRates.mockResolvedValue(null);
    const { $or } = await maxPriceCondition(100, "XXX");
    expect($or).toContainEqual({ currency: { $in: ["KES", null] }, price: { $lte: 100 } });
  });
});
