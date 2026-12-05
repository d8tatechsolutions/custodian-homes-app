"use client";

import { ExternalLink, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import {
  type Instalment,
  type Project,
  postJson,
} from "@/components/developments/DevelopmentsPanel";
import { T } from "@/components/i18n/T";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { formatDate, formatKES } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { reasonText } from "@/lib/listing-check/rules";
import { isUserFacingError } from "@/lib/public-error";

const STATUS_WORD: Record<Project["status"], string> = {
  draft: "Draft",
  selling: "On the Marketplace",
  completed: "Completed, selling",
  handed_over: "Handed over",
};

export const RESERVATION_WORD: Record<string, string> = {
  requested: "Requested",
  confirmed: "Reserved",
  sold: "Sold",
  cancelled: "Cancelled",
  declined: "Not accepted",
};

const SALE_WORD: Record<string, string> = {
  available: "For sale",
  reserved: "Reserved",
  sold: "Sold",
};

function useAction(onChanged: () => void) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(t(done));
      onChanged();
      return true;
    } catch (err) {
      const reasons = (err as { reasons?: { code: string; field?: string }[] }).reasons;
      toast.error(isUserFacingError(err) ? t(err.message) : t("Something went wrong"), {
        description: reasons?.length
          ? reasons.map((r) => reasonText(r as never, t)).join(" · ")
          : undefined,
      });
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

export function ProjectCard({ project, onChanged }: { project: Project; onChanged: () => void }) {
  const t = useT();
  const { busy, run } = useAction(onChanged);
  const handedOver = project.status === "handed_over";
  const live = project.status === "selling" || project.status === "completed";
  const requested = project.reservations.filter((r) => r.status === "requested").length;

  return (
    <article className="rounded-2xl border border-border bg-card p-5 shadow-soft">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-xl font-semibold">{project.name}</h2>
          <p className="text-sm text-muted-foreground">
            {project.location}
            {project.expectedCompletion
              ? ` · ${t("Completion {date}", { date: formatDate(project.expectedCompletion) })}`
              : ""}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Badge variant="outline" className="rounded-full">
              <T>{STATUS_WORD[project.status]}</T>
            </Badge>
            {requested > 0 && (
              <Badge className="rounded-full bg-warning/15 text-warning hover:opacity-100">
                {t("{count} to answer", { count: String(requested) })}
              </Badge>
            )}
          </div>
        </div>
        {!handedOver && (
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
            {live ? (
              <>
                <Button asChild variant="outline" className="rounded-full">
                  <Link href={`/marketplace/developments/${project.id}`}>
                    <ExternalLink className="mr-1 h-4 w-4" />
                    <T>{"View"}</T>
                  </Link>
                </Button>
                <Button
                  variant="outline"
                  className="rounded-full"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () => postJson(`/api/v1/developments/${project.id}`, { action: "unpublish" }),
                      "Taken off the Marketplace",
                    )
                  }
                >
                  <T>{"Unpublish"}</T>
                </Button>
              </>
            ) : (
              <Button
                className="col-span-2 rounded-full"
                disabled={busy}
                onClick={() =>
                  void run(
                    () => postJson(`/api/v1/developments/${project.id}`, { action: "publish" }),
                    "On the Marketplace",
                  )
                }
              >
                <T>{"Publish on the Marketplace"}</T>
              </Button>
            )}
            {project.status === "selling" && (
              <Button
                variant="outline"
                className="col-span-2 rounded-full"
                disabled={busy}
                onClick={() =>
                  void run(
                    () => postJson(`/api/v1/developments/${project.id}`, { action: "complete" }),
                    "Marked completed",
                  )
                }
              >
                <T>{"Mark completed"}</T>
              </Button>
            )}
          </div>
        )}
      </div>

      {project.checkReasons.length > 0 && !live && (
        <ul className="mt-3 list-disc rounded-xl bg-destructive/10 p-3 pl-7 text-sm text-destructive">
          {project.checkReasons.map((r) => (
            <li key={`${r.code}-${r.field ?? ""}`}>{reasonText(r as never, t)}</li>
          ))}
        </ul>
      )}

      <Tabs defaultValue={requested > 0 ? "reservations" : "prices"} className="mt-4">
        <TabsList className="h-auto flex-wrap">
          <TabsTrigger value="prices">
            <T>{"Prices"}</T>
          </TabsTrigger>
          <TabsTrigger value="reservations">
            <T>{"Reservations"}</T>
          </TabsTrigger>
          <TabsTrigger value="updates">
            <T>{"Updates"}</T>
          </TabsTrigger>
          <TabsTrigger value="brokers">
            <T>{"Brokers"}</T>
          </TabsTrigger>
          <TabsTrigger value="handover">
            <T>{"Handover"}</T>
          </TabsTrigger>
        </TabsList>
        <TabsContent value="prices">
          <PricesTab project={project} onChanged={onChanged} />
        </TabsContent>
        <TabsContent value="reservations">
          <ReservationsTab project={project} onChanged={onChanged} />
        </TabsContent>
        <TabsContent value="updates">
          <UpdatesTab project={project} onChanged={onChanged} />
        </TabsContent>
        <TabsContent value="brokers">
          <BrokersTab project={project} onChanged={onChanged} />
        </TabsContent>
        <TabsContent value="handover">
          <HandoverTab project={project} onChanged={onChanged} />
        </TabsContent>
      </Tabs>
    </article>
  );
}

function PricesTab({ project, onChanged }: { project: Project; onChanged: () => void }) {
  const t = useT();
  const { busy, run } = useAction(onChanged);
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(project.units.map((u) => [u.unitId, u.price ? String(u.price) : ""])),
  );
  if (project.units.length === 0) {
    return (
      <p className="py-4 text-sm text-muted-foreground">
        <T>{"This property has no units yet. Add blocks and units from its Structure page."}</T>
      </p>
    );
  }
  const save = () =>
    run(
      () =>
        postJson(
          `/api/v1/developments/${project.id}/prices`,
          {
            prices: project.units
              .filter((u) => !u.saleStatus || u.saleStatus === "available")
              .map((u) => ({
                unitId: u.unitId,
                price: prices[u.unitId] ? Number(prices[u.unitId]) : null,
              })),
          },
          "PUT",
        ),
      "Prices saved",
    );
  return (
    <div className="space-y-3 pt-3">
      <p className="text-xs text-muted-foreground">
        <T>{"Leave a price empty to keep that unit off sale (for example to let it)."}</T>
      </p>
      <ul className="divide-y divide-border rounded-xl border border-border">
        {project.units.map((u) => {
          const locked = u.saleStatus === "reserved" || u.saleStatus === "sold";
          return (
            <li key={u.unitId} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <div className="min-w-0">
                <p className="truncate font-medium">{u.name}</p>
                <p className="text-xs text-muted-foreground">
                  {u.saleStatus ? t(SALE_WORD[u.saleStatus] ?? u.saleStatus) : t("Not for sale")}
                  {u.occupied ? ` · ${t("Let")}` : ""}
                </p>
              </div>
              <Input
                aria-label={t("Price of {unit}", { unit: u.name })}
                className="w-40"
                type="number"
                inputMode="decimal"
                min={1}
                placeholder="KES"
                value={prices[u.unitId] ?? ""}
                disabled={locked || u.occupied || project.status === "handed_over"}
                onChange={(e) => setPrices({ ...prices, [u.unitId]: e.target.value })}
              />
            </li>
          );
        })}
      </ul>
      {project.status !== "handed_over" && (
        <div className="flex justify-end">
          <Button className="rounded-full" disabled={busy} onClick={() => void save()}>
            <T>{"Save prices"}</T>
          </Button>
        </div>
      )}
    </div>
  );
}

function owing(instalments: Instalment[]) {
  return instalments.reduce((sum, i) => sum + Math.max(0, i.amount - i.paidAmount), 0);
}

function ReservationsTab({ project, onChanged }: { project: Project; onChanged: () => void }) {
  const t = useT();
  const { busy, run } = useAction(onChanged);
  const [broker, setBroker] = useState<Record<string, string>>({});
  const [closing, setClosing] = useState<{ id: string; action: "decline" | "cancel" } | null>(null);
  const [reason, setReason] = useState("");
  const [paying, setPaying] = useState<{ id: string; number: number } | null>(null);
  const [payment, setPayment] = useState({
    amount: "",
    method: "mpesa",
    reference: "",
    paidOn: new Date().toISOString().slice(0, 10),
  });

  if (project.reservations.length === 0) {
    return (
      <p className="py-4 text-sm text-muted-foreground">
        <T>{"No reservations yet."}</T>
      </p>
    );
  }

  return (
    <ul className="space-y-3 pt-3">
      {project.reservations.map((r) => (
        <li key={r.id} className="rounded-xl border border-border p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-medium">
                {r.unitName} · {formatKES(r.price)}
              </p>
              <p className="text-sm text-muted-foreground">
                {r.buyerName} {r.buyerContact ? `· ${r.buyerContact}` : ""}
                {r.brokerName ? ` · ${t("Broker: {name}", { name: r.brokerName })}` : ""}
              </p>
              {r.message ? <p className="mt-1 text-sm">{r.message}</p> : null}
            </div>
            <Badge variant="outline" className="rounded-full">
              <T>{RESERVATION_WORD[r.status] ?? r.status}</T>
            </Badge>
          </div>

          {r.status === "requested" && (
            <div className="mt-3 space-y-2">
              {project.brokers.length > 0 && (
                <Select
                  value={broker[r.id] ?? "none"}
                  onValueChange={(v) => setBroker({ ...broker, [r.id]: v })}
                >
                  <SelectTrigger aria-label={t("Broker who brought the buyer")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{t("No broker")}</SelectItem>
                    {project.brokers.map((b) => (
                      <SelectItem key={b.brokerUserId} value={b.brokerUserId}>
                        {b.name} ({b.commissionPercent}%)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
                <Button
                  variant="outline"
                  className="rounded-full"
                  disabled={busy}
                  onClick={() => setClosing({ id: r.id, action: "decline" })}
                >
                  <T>{"Decline"}</T>
                </Button>
                <Button
                  className="rounded-full"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () =>
                        postJson(`/api/v1/reservations/${r.id}`, {
                          action: "confirm",
                          ...(broker[r.id] && broker[r.id] !== "none"
                            ? { brokerUserId: broker[r.id] }
                            : {}),
                        }),
                      "Reserved. The buyer has their payment plan.",
                    )
                  }
                >
                  <T>{"Confirm reservation"}</T>
                </Button>
              </div>
            </div>
          )}

          {(r.status === "confirmed" || r.status === "sold") && (
            <div className="mt-3 space-y-2">
              <p className="text-sm">
                {t("Still owed: {amount}", { amount: formatKES(owing(r.instalments)) })}
              </p>
              <ul className="divide-y divide-border rounded-lg border border-border text-sm">
                {r.instalments.map((i) => {
                  const left = Math.max(0, i.amount - i.paidAmount);
                  return (
                    <li
                      key={i.number}
                      className="flex flex-wrap items-center justify-between gap-2 p-2"
                    >
                      <span>
                        {i.number === 0
                          ? t("Deposit")
                          : t("Instalment {n}", { n: String(i.number) })}
                        {" · "}
                        {i.dueDate ? formatDate(i.dueDate) : ""}
                      </span>
                      <span className="tabular-nums">
                        {formatKES(i.paidAmount)} / {formatKES(i.amount)}
                      </span>
                      {r.status === "confirmed" && left > 0 && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="rounded-full"
                          onClick={() => {
                            setPaying({ id: r.id, number: i.number });
                            setPayment((p) => ({ ...p, amount: String(left) }));
                          }}
                        >
                          <T>{"Record payment"}</T>
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
              {paying?.id === r.id && (
                <div className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor={`amt-${r.id}`}>{t("Amount (KES)")}</Label>
                    <Input
                      id={`amt-${r.id}`}
                      type="number"
                      inputMode="decimal"
                      value={payment.amount}
                      onChange={(e) => setPayment({ ...payment, amount: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{t("How")}</Label>
                    <Select
                      value={payment.method}
                      onValueChange={(v) => setPayment({ ...payment, method: v })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="mpesa">M-Pesa</SelectItem>
                        <SelectItem value="bank">{t("Bank transfer")}</SelectItem>
                        <SelectItem value="cash">{t("Cash")}</SelectItem>
                        <SelectItem value="other">{t("Other")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`ref-${r.id}`}>{t("Reference (M-Pesa or bank)")}</Label>
                    <Input
                      id={`ref-${r.id}`}
                      value={payment.reference}
                      maxLength={100}
                      onChange={(e) => setPayment({ ...payment, reference: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`on-${r.id}`}>{t("Paid on")}</Label>
                    <Input
                      id={`on-${r.id}`}
                      type="date"
                      max={new Date().toISOString().slice(0, 10)}
                      value={payment.paidOn}
                      onChange={(e) => setPayment({ ...payment, paidOn: e.target.value })}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:col-span-2 sm:flex sm:justify-end">
                    <Button
                      variant="outline"
                      className="rounded-full"
                      onClick={() => setPaying(null)}
                    >
                      <T>{"Cancel"}</T>
                    </Button>
                    <Button
                      className="rounded-full"
                      disabled={busy}
                      onClick={() =>
                        void run(
                          () =>
                            postJson(`/api/v1/reservations/${r.id}`, {
                              action: "pay",
                              number: paying.number,
                              amount: Number(payment.amount),
                              method: payment.method,
                              reference: payment.reference.trim(),
                              paidOn: payment.paidOn,
                            }),
                          "Payment recorded",
                        ).then((ok) => ok && setPaying(null))
                      }
                    >
                      <T>{"Save"}</T>
                    </Button>
                  </div>
                </div>
              )}
              {r.status === "confirmed" && (
                <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
                  <Button
                    variant="outline"
                    className="rounded-full text-destructive"
                    disabled={busy}
                    onClick={() => setClosing({ id: r.id, action: "cancel" })}
                  >
                    <T>{"Cancel reservation"}</T>
                  </Button>
                  <Button
                    variant="outline"
                    className="rounded-full"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () => postJson(`/api/v1/reservations/${r.id}`, { action: "sold" }),
                        "Marked sold",
                      )
                    }
                  >
                    <T>{"Mark sold"}</T>
                  </Button>
                </div>
              )}
            </div>
          )}

          {closing?.id === r.id && (
            <div className="mt-3 space-y-2">
              <Textarea
                value={reason}
                maxLength={500}
                placeholder={t("Reason (the buyer sees this)")}
                onChange={(e) => setReason(e.target.value)}
              />
              <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
                <Button variant="outline" className="rounded-full" onClick={() => setClosing(null)}>
                  <T>{"Back"}</T>
                </Button>
                <Button
                  className="rounded-full"
                  disabled={busy || reason.trim().length < 3}
                  onClick={() =>
                    void run(
                      () =>
                        postJson(`/api/v1/reservations/${r.id}`, {
                          action: closing.action,
                          reason: reason.trim(),
                        }),
                      closing.action === "decline" ? "Request declined" : "Reservation cancelled",
                    ).then((ok) => {
                      if (ok) {
                        setClosing(null);
                        setReason("");
                      }
                    })
                  }
                >
                  <T>{"Send"}</T>
                </Button>
              </div>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function UpdatesTab({ project, onChanged }: { project: Project; onChanged: () => void }) {
  const t = useT();
  const { busy, run } = useAction(onChanged);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  return (
    <div className="space-y-4 pt-3">
      {project.status !== "handed_over" && (
        <div className="space-y-2 rounded-xl border border-border p-3">
          <Input
            value={title}
            maxLength={150}
            placeholder={t("Title, for example: Roof finished on Block A")}
            onChange={(e) => setTitle(e.target.value)}
          />
          <Textarea
            value={body}
            maxLength={5000}
            placeholder={t("What changed on site")}
            onChange={(e) => setBody(e.target.value)}
          />
          <div className="flex justify-end">
            <Button
              className="rounded-full"
              disabled={busy || title.trim().length < 3}
              onClick={() =>
                void run(
                  () =>
                    postJson(`/api/v1/developments/${project.id}/updates`, {
                      title: title.trim(),
                      body: body.trim(),
                    }),
                  "Update sent to your buyers",
                ).then((ok) => {
                  if (ok) {
                    setTitle("");
                    setBody("");
                  }
                })
              }
            >
              <T>{"Send update to buyers"}</T>
            </Button>
          </div>
        </div>
      )}
      {project.updates.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          <T>{"No updates yet."}</T>
        </p>
      ) : (
        <ul className="space-y-2">
          {project.updates.map((u) => (
            <li key={u.id} className="rounded-xl border border-border p-3 text-sm">
              <p className="font-medium">{u.title}</p>
              {u.body ? (
                <p className="mt-1 whitespace-pre-line text-muted-foreground">{u.body}</p>
              ) : null}
              <p className="mt-1 text-xs text-muted-foreground">
                {u.createdAt ? formatDate(u.createdAt) : ""}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function BrokersTab({ project, onChanged }: { project: Project; onChanged: () => void }) {
  const t = useT();
  const { busy, run } = useAction(onChanged);
  const [contact, setContact] = useState("");
  const [rate, setRate] = useState("3");
  return (
    <div className="space-y-4 pt-3">
      <p className="text-xs text-muted-foreground">
        <T>
          {
            "Several brokers can sell this project. When you confirm a reservation you choose the broker who brought the buyer; their commission is owed when the unit is sold."
          }
        </T>
      </p>
      {project.status !== "handed_over" && (
        <div className="grid gap-2 sm:grid-cols-[1fr_8rem_auto]">
          <Input
            value={contact}
            placeholder={t("Broker's email or phone")}
            onChange={(e) => setContact(e.target.value)}
          />
          <Input
            type="number"
            inputMode="decimal"
            min={0.1}
            max={100}
            step="0.5"
            aria-label={t("Commission %")}
            value={rate}
            onChange={(e) => setRate(e.target.value)}
          />
          <Button
            className="rounded-full"
            disabled={busy || !contact.trim()}
            onClick={() =>
              void run(
                () =>
                  postJson(`/api/v1/developments/${project.id}/brokers`, {
                    ...(contact.includes("@")
                      ? { email: contact.trim() }
                      : { phone: contact.trim() }),
                    commissionPercent: Number(rate),
                  }),
                "Broker added",
              ).then((ok) => ok && setContact(""))
            }
          >
            <T>{"Add broker"}</T>
          </Button>
        </div>
      )}
      {project.brokers.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          <T>{"No brokers yet."}</T>
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border text-sm">
          {project.brokers.map((b) => (
            <li key={b.brokerUserId} className="flex items-center justify-between gap-2 p-3">
              <span>
                {b.name} · {b.commissionPercent}%
              </span>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("Remove")}
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const res = await fetch(
                      `/api/v1/developments/${project.id}/brokers?brokerUserId=${b.brokerUserId}`,
                      { method: "DELETE" },
                    );
                    if (!res.ok) throw new Error("Could not remove the broker");
                  }, "Broker removed")
                }
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function HandoverTab({ project, onChanged }: { project: Project; onChanged: () => void }) {
  const t = useT();
  const { busy, run } = useAction(onChanged);
  const [contact, setContact] = useState("");
  if (project.status === "handed_over") {
    return (
      <p className="py-4 text-sm text-muted-foreground">
        <T>{"This building was handed over to its new owner."}</T>
      </p>
    );
  }
  return (
    <div className="space-y-3 pt-3 text-sm">
      <p className="text-muted-foreground">
        <T>
          {
            "When the building is finished, hand it over to an owner account: they become its owner once they accept. First close every open reservation and move any tenants. To keep it and have it run for you, appoint a property manager on the Management page instead."
          }
        </T>
      </p>
      {project.handoverOfferedTo ? (
        <p className="rounded-xl bg-muted/50 p-3">
          {t("Offered to {name}. Waiting for them to accept.", { name: project.handoverOfferedTo })}
        </p>
      ) : null}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          value={contact}
          placeholder={t("New owner's email or phone")}
          onChange={(e) => setContact(e.target.value)}
        />
        <Button
          className="rounded-full"
          disabled={busy || !contact.trim()}
          onClick={() =>
            void run(
              () =>
                postJson(`/api/v1/developments/${project.id}/handover`, {
                  ...(contact.includes("@")
                    ? { email: contact.trim() }
                    : { phone: contact.trim() }),
                }),
              "Handover offered",
            ).then((ok) => ok && setContact(""))
          }
        >
          <T>{"Offer handover"}</T>
        </Button>
      </div>
    </div>
  );
}
