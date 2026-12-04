/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { plainText } from "@/lib/i18n/plain";
import { pdfSafe, renderPdf } from "@/lib/invoice-pdf";

describe("PDF invoices (INV-9)", () => {
  it("keeps text the standard fonts can draw", () => {
    expect(pdfSafe("Owner’s “home” – 2 m³ → done…")).toBe(`Owner's "home" - 2 m³ -> done...`);
    expect(pdfSafe("Line\nbreak")).toBe("Line break");
    expect(pdfSafe("家")).toBe("?");
  });

  it("draws an invoice, even with a logo it cannot read", async () => {
    const bytes = await renderPdf(
      {
        kind: "invoice",
        number: "INV-2027-0001",
        date: "1 Jan 2027",
        period: "January 2027",
        tenantName: "TEST - Amina",
        homeLabel: "A1, TEST - Sunrise Court",
        dueDate: "5 Jan 2027",
        lines: [
          { label: "Rent", amount: "KES 20,000" },
          { label: "Water", amount: "KES 1,500" },
        ],
        total: { label: "Total", amount: "KES 21,500" },
        extra: [{ label: "Balance", value: "KES 21,500" }],
        note: "Thank you.",
      },
      {
        name: "TEST - Owner Ltd",
        phone: "0700 000000",
        logo: { bytes: new Uint8Array([1, 2, 3]), type: "png" },
      },
      plainText,
      "Custodian Homes",
    );
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(1000);
  });
});
