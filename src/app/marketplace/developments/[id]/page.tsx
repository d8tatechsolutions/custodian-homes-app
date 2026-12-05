"use client";

import { BadgeCheck, Building, CalendarClock, MapPin } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import { MarketingShell } from "@/components/MarketingShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { formatDate, formatKES } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isOptimizableImage } from "@/lib/image-hosts";
import { isUserFacingError } from "@/lib/public-error";
import { isHomeSeeker } from "@/lib/roles";

interface Detail {
  id: string;
  name: string;
  description: string;
  location: string;
  photos: string[];
  expectedCompletion: string | null;
  completed: boolean;
  deposit: { kind: "fixed" | "percent"; value: number };
  plan: { instalments: number; everyMonths: number };
  developer: { name: string; verified: boolean };
  units: { unitId: string; name: string; price: number; saleStatus: string }[];
  updates: { id: string; title: string; body: string; createdAt: string | null }[];
}

const SALE_WORD: Record<string, string> = {
  available: "For sale",
  reserved: "Reserved",
  sold: "Sold",
};

/** A new development's public page (decision 2026-12-03): units, prices and reserving. */
export default function DevelopmentPage() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [missing, setMissing] = useState(false);
  const [reserving, setReserving] = useState<Detail["units"][number] | null>(null);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let ignore = false;
    fetch(`/api/v1/marketplace/developments/${id}`)
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (ignore) return;
        if (res.ok) setDetail(json.data);
        else setMissing(true);
      })
      .catch(() => !ignore && setMissing(true));
    return () => {
      ignore = true;
    };
  }, [id]);

  const canReserve = !user || isHomeSeeker(user.role);

  const start = (unit: Detail["units"][number]) => {
    if (!user) {
      router.push(`/auth?from=/marketplace/developments/${id}`);
      return;
    }
    setReserving(unit);
  };

  const send = async () => {
    if (!reserving) return;
    setSending(true);
    try {
      const res = await fetch(`/api/v1/marketplace/developments/${id}/reserve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unitId: reserving.unitId, message: message.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not send the request");
      toast.success(t("Request sent"), {
        description: t("The developer will confirm it and agree the deposit with you."),
      });
      setReserving(null);
      setMessage("");
    } catch (err) {
      toast.error(t("Could not send the request"), {
        description: isUserFacingError(err) ? t(err.message) : undefined,
      });
    } finally {
      setSending(false);
    }
  };

  if (missing) {
    return (
      <MarketingShell>
        <div className="container py-20 text-center">
          <h1 className="font-display text-2xl font-semibold">
            <T>{"This project is not on the Marketplace"}</T>
          </h1>
          <Button asChild className="mt-6 rounded-full">
            <Link href="/marketplace">
              <T>{"Back to the Marketplace"}</T>
            </Link>
          </Button>
        </div>
      </MarketingShell>
    );
  }
  if (!detail) {
    return (
      <MarketingShell>
        <div className="container py-20 text-center text-muted-foreground">
          <T>{"Loading…"}</T>
        </div>
      </MarketingShell>
    );
  }

  const deposit =
    detail.deposit.kind === "percent"
      ? t("{value}% of the price", { value: String(detail.deposit.value) })
      : formatKES(detail.deposit.value);

  return (
    <MarketingShell>
      <div className="container space-y-8 py-10">
        <div>
          <Badge className="rounded-full bg-primary text-primary-foreground">
            <T>{detail.completed ? "Ready to move in" : "New development"}</T>
          </Badge>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight md:text-5xl">
            {detail.name}
          </h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground">
            <span className="flex items-center gap-1">
              <MapPin className="h-4 w-4" />
              {detail.location}
            </span>
            {detail.expectedCompletion && !detail.completed ? (
              <span className="flex items-center gap-1">
                <CalendarClock className="h-4 w-4" />
                {t("Completion {date}", { date: formatDate(detail.expectedCompletion) })}
              </span>
            ) : null}
            <span className="flex items-center gap-1">
              <Building className="h-4 w-4" />
              {detail.developer.name}
              {detail.developer.verified ? (
                <BadgeCheck className="h-4 w-4 text-primary" aria-label={t("Verified developer")} />
              ) : null}
            </span>
          </p>
        </div>

        {detail.photos.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {detail.photos.slice(0, 6).map((photo) => (
              <div
                key={photo}
                className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-muted"
              >
                <Image
                  src={photo}
                  alt={detail.name}
                  fill
                  sizes="(max-width: 640px) 100vw, 33vw"
                  className="object-cover"
                  unoptimized={!isOptimizableImage(photo)}
                />
              </div>
            ))}
          </div>
        )}

        {detail.description ? (
          <p className="max-w-3xl whitespace-pre-line text-muted-foreground">
            {detail.description}
          </p>
        ) : null}

        <div className="rounded-2xl border border-border bg-card p-4 text-sm">
          <p>
            <span className="font-medium">
              <T>{"Booking deposit"}</T>:
            </span>{" "}
            {deposit}
          </p>
          <p>
            <span className="font-medium">
              <T>{"Payment plan"}</T>:
            </span>{" "}
            {t("the rest in instalments. Number of instalments: {n}. Months between them: {m}.", {
              n: String(detail.plan.instalments),
              m: String(detail.plan.everyMonths),
            })}
          </p>
          <p className="mt-2 text-xs text-muted-foreground">
            <T>
              {
                "Payments are made to the developer directly, not through Custodian Homes. Keep every reference."
              }
            </T>
          </p>
        </div>

        <section aria-labelledby="units">
          <h2 id="units" className="mb-3 font-display text-2xl font-semibold">
            <T>{"Units"}</T>
          </h2>
          <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
            {detail.units.map((u) => (
              <li key={u.unitId} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <p className="font-medium">{u.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatKES(u.price)} · <T>{SALE_WORD[u.saleStatus] ?? u.saleStatus}</T>
                  </p>
                </div>
                {u.saleStatus === "available" && canReserve ? (
                  <Button className="rounded-full" onClick={() => start(u)}>
                    <T>{"Reserve"}</T>
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
          {!canReserve && (
            <p className="mt-3 text-sm text-muted-foreground">
              <T>{"Only member and tenant accounts can reserve a home."}</T>
            </p>
          )}
        </section>

        {detail.updates.length > 0 && (
          <section aria-labelledby="progress">
            <h2 id="progress" className="mb-3 font-display text-2xl font-semibold">
              <T>{"Progress"}</T>
            </h2>
            <ul className="space-y-3">
              {detail.updates.map((u) => (
                <li key={u.id} className="rounded-2xl border border-border bg-card p-4">
                  <p className="font-medium">{u.title}</p>
                  {u.body ? (
                    <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">
                      {u.body}
                    </p>
                  ) : null}
                  <p className="mt-1 text-xs text-muted-foreground">
                    {u.createdAt ? formatDate(u.createdAt) : ""}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <Dialog
        open={reserving !== null}
        onOpenChange={(open) => !open && !sending && setReserving(null)}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("Reserve {unit}", { unit: reserving?.name ?? "" })}</DialogTitle>
            <DialogDescription>
              {reserving
                ? t(
                    "Price {price}. The developer confirms the reservation and the deposit with you.",
                    {
                      price: formatKES(reserving.price),
                    },
                  )
                : null}
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={message}
            maxLength={2000}
            placeholder={t("A message to the developer (optional)")}
            onChange={(e) => setMessage(e.target.value)}
          />
          <DialogFooter className="gap-2">
            <Button variant="outline" disabled={sending} onClick={() => setReserving(null)}>
              <T>{"Cancel"}</T>
            </Button>
            <Button disabled={sending} onClick={() => void send()}>
              <T>{"Send request"}</T>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </MarketingShell>
  );
}
