import { render, screen } from "@testing-library/react";
import { Wallet } from "lucide-react";
import { describe, expect, it } from "vitest";
import { StatCard, statValueSize } from "@/components/StatCard";

describe("StatCard", () => {
  it("steps long values down in size so they fit a phone card", () => {
    expect(statValueSize("12")).toBe("text-3xl");
    expect(statValueSize("KES 0")).toBe("text-3xl");
    expect(statValueSize("KES 45,000")).toBe("text-xl");
    expect(statValueSize("KES 12,450,000")).toBe("text-lg");
  });

  it("shows the full amount, never abbreviated", () => {
    render(<StatCard label="Monthly rent" value="KES 12,450,000" icon={Wallet} />);
    const value = screen.getByText("KES 12,450,000");
    expect(value.className).toContain("text-lg");
    expect(value.className).toContain("break-words");
  });
});
