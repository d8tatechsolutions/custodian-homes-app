"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CURRENCY_INFO, type CurrencyCode, currencyOf } from "@/lib/currency";
import { formatDateTime } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

interface Quote {
  from: CurrencyCode;
  to: CurrencyCode;
  rate: number;
  source: string;
  publishedAt: string;
}

function rateText(rate: number): string {
  return rate >= 1 ? rate.toFixed(4) : rate.toPrecision(4);
}

/**
 * Switches the currency a property bills in (client decision 2026-12-11):
 * every price setting and running lease is converted at the rate shown here,
 * from the next invoice; past invoices, payments and deposits keep theirs.
 * Owners and property managers only (the server checks).
 */
export function PropertyCurrencyDialog({
  propertyId,
  open,
  onOpenChange,
  onChanged,
}: {
  propertyId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: (currency: CurrencyCode) => void;
}) {
  const t = useT();
  const [current, setCurrent] = useState<CurrencyCode | null>(null);
  const [choices, setChoices] = useState<CurrencyCode[]>([]);
  const [to, setTo] = useState<CurrencyCode | "">("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!open) return;
    let ignore = false;
    setError("");
    setQuote(null);
    setTo("");
    fetch(`/api/v1/properties/${propertyId}/currency`, { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (ignore) return;
        if (!res.ok) {
          setError(json.error || t("Something went wrong"));
          return;
        }
        setCurrent(currencyOf(json.data?.currency));
        setChoices((json.data?.choices ?? []).map(currencyOf));
      })
      .catch(() => !ignore && setError(t("Something went wrong")));
    return () => {
      ignore = true;
    };
  }, [open, propertyId, t]);

  useEffect(() => {
    if (!open || !to) return;
    void reload;
    let ignore = false;
    setQuote(null);
    setError("");
    fetch(`/api/v1/properties/${propertyId}/currency?to=${to}`, { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (ignore) return;
        if (!res.ok) setError(json.error || t("Something went wrong"));
        else setQuote(json.data?.quote ?? null);
      })
      .catch(() => !ignore && setError(t("Something went wrong")));
    return () => {
      ignore = true;
    };
  }, [open, propertyId, to, t, reload]);

  const confirm = async () => {
    if (!quote) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/properties/${propertyId}/currency`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to: quote.to, confirmedRate: quote.rate }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not change the currency");
      toast.success(t("This property now bills in {currency}.", { currency: quote.to }));
      onChanged(quote.to);
      onOpenChange(false);
    } catch (err) {
      const message = isUserFacingError(err) ? t(err.message) : t("Something went wrong");
      toast.error(t("Could not change the currency"), { description: message });
      // The rate may have moved: show the new one.
      setReload((n) => n + 1);
    } finally {
      setBusy(false);
    }
  };

  const others = choices.filter((c) => c !== current);

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("Change the billing currency")}</DialogTitle>
          <DialogDescription>
            {t(
              "Rents, service fees, the late-fee cap, the water rate and running leases are converted at today's rate and apply from the next invoice. Past invoices, payments and deposits keep their currency.",
            )}
          </DialogDescription>
        </DialogHeader>

        {current && (
          <p className="text-sm">
            {t("Now: {currency}", { currency: `${current} · ${t(CURRENCY_INFO[current].name)}` })}
          </p>
        )}

        {others.length > 0 ? (
          <div className="space-y-2">
            <Label htmlFor="currency-to">{t("New currency")}</Label>
            <Select value={to} onValueChange={(v) => setTo(currencyOf(v))}>
              <SelectTrigger id="currency-to">
                <SelectValue placeholder={t("Choose a currency")} />
              </SelectTrigger>
              <SelectContent>
                {others.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c} · {t(CURRENCY_INFO[c].name)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : (
          current && (
            <p className="text-sm text-muted-foreground">
              {t("This property can only bill in {currency}.", { currency: current })}
            </p>
          )
        )}

        {to && !quote && !error && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t("Getting today's rate…")}
          </p>
        )}
        {quote && (
          <div className="rounded-xl border border-border bg-muted/40 p-3 text-sm">
            <p className="font-medium">
              {t("1 {from} = {rate} {to}", {
                from: quote.from,
                rate: rateText(quote.rate),
                to: quote.to,
              })}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {t(
                "Rate of {time}. If it moves more than 1% before you confirm, you will see the new one.",
                {
                  time: formatDateTime(quote.publishedAt),
                },
              )}
            </p>
          </div>
        )}
        {error && <p className="text-sm text-destructive">{t(error)}</p>}

        <DialogFooter>
          <Button
            variant="outline"
            className="rounded-full"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            {t("Cancel")}
          </Button>
          <Button className="rounded-full" disabled={busy || !quote} onClick={confirm}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {t("Convert and switch")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
