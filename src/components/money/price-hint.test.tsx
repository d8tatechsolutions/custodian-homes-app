import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PriceHint } from "@/components/money/PriceHint";
import { resetVisitorCurrency, setVisitorCurrency } from "@/hooks/use-visitor-currency";

function mockApi(country: string) {
  const fetchMock = vi.fn(async (url: string) =>
    url.startsWith("/api/v1/launch")
      ? new Response(JSON.stringify({ data: { country } }))
      : new Response(
          JSON.stringify({
            data: { rates: { USD: 1, KES: 125, GBP: 0.8 }, source: "test", publishedAt: "" },
          }),
        ),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => {
  resetVisitorCurrency();
  sessionStorage.clear();
  // biome-ignore lint/suspicious/noDocumentCookie: clearing the preference between tests
  document.cookie = "ch-currency=; Max-Age=0; Path=/";
});
afterEach(() => vi.unstubAllGlobals());

describe("PriceHint", () => {
  it("shows a price in the currency of the country the visitor connects from", async () => {
    mockApi("GB");
    render(<PriceHint amount={12_500} currency="KES" />);
    expect(await screen.findByText("≈ £80.00")).toBeInTheDocument();
  });

  it("shows nothing when the price is already in their currency", async () => {
    const fetchMock = mockApi("KE");
    const { container } = render(<PriceHint amount={12_500} />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
    expect(fetchMock).not.toHaveBeenCalledWith("/api/v1/fx/rates");
  });

  it("follows the visitor's own choice, and 'as listed' turns it off", async () => {
    mockApi("GB");
    const { container } = render(<PriceHint amount={12_500} />);
    act(() => setVisitorCurrency("USD"));
    expect(await screen.findByText("≈ $100.00")).toBeInTheDocument();
    act(() => setVisitorCurrency("none"));
    expect(container).toBeEmptyDOMElement();
  });
});
