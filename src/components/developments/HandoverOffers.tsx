"use client";

import { Building, Check, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

interface Offer {
  id: string;
  name: string;
  location: string;
  developerName: string;
}

/** Buildings a developer offered to hand over to this owner. Hidden when there are none. */
export function HandoverOffers() {
  const t = useT();
  const [offers, setOffers] = useState<Offer[]>([]);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/v1/handovers", { cache: "no-store" }).catch(() => null);
    const json = res?.ok ? await res.json().catch(() => ({})) : {};
    setOffers(Array.isArray(json.data) ? json.data : []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (offers.length === 0) return null;

  const answer = async (offer: Offer, action: "accept" | "decline") => {
    setBusy(offer.id);
    try {
      const res = await fetch(`/api/v1/handovers/${offer.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not answer the handover");
      toast.success(
        t(
          action === "accept"
            ? "The building is now yours. It is in your Portfolio."
            : "Offer declined",
        ),
      );
      await load();
    } catch (err) {
      toast.error(t("Could not answer the handover"), {
        description: isUserFacingError(err) ? t(err.message) : undefined,
      });
    } finally {
      setBusy("");
    }
  };

  return (
    <section
      className="rounded-2xl border border-primary/30 bg-primary/5 p-5"
      aria-label={t("Buildings offered to you")}
    >
      <h2 className="mb-3 flex items-center gap-2 font-display text-lg">
        <Building className="h-4 w-4 text-primary" />
        <T>{"Buildings offered to you"}</T>
      </h2>
      <ul className="space-y-3">
        {offers.map((offer) => (
          <li
            key={offer.id}
            className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <p className="text-sm">
              {t(
                "{developer} wants to hand {project} over to you. Accepting makes you its owner.",
                {
                  developer: offer.developerName || t("A developer"),
                  project: offer.name,
                },
              )}
            </p>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
              <Button
                variant="outline"
                className="rounded-full"
                disabled={busy === offer.id}
                onClick={() => void answer(offer, "decline")}
              >
                <X className="mr-1 h-4 w-4" />
                <T>{"Decline"}</T>
              </Button>
              <Button
                className="rounded-full"
                disabled={busy === offer.id}
                onClick={() => void answer(offer, "accept")}
              >
                <Check className="mr-1 h-4 w-4" />
                <T>{"Accept"}</T>
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
