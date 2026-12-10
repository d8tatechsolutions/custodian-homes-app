"use client";

import { HandCoins } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { LoadError } from "@/components/common/LoadError";
import { T } from "@/components/i18n/T";
import { StatCard } from "@/components/StatCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { CommissionEntry, CommissionPerson } from "@/lib/crm/commission";
import { useT } from "@/lib/i18n/client";
import { crmSend, useCrm, useCrmData } from "./crm-client";
import { amountProps, day, Field, FormDialog, Loading, money, Section, useAction } from "./crm-ui";

const TYPE_LABELS: Record<string, string> = {
  earned: "Earned",
  advance: "Advance",
  payout: "Paid out",
  clawback: "Clawed back",
};

interface BrokerCommission {
  balance: { earned: number; advances: number; paid: number; clawedBack: number; owed: number };
  entries: {
    id: string;
    type: string;
    amount: number;
    projectName: string;
    note: string;
    at: string;
  }[];
}

/** Commission: what each person earned, was advanced and paid, and what is still owed. */
export function CommissionView() {
  const crm = useCrm();
  if (crm.me.kind === "broker") return <BrokerView />;
  return <TeamCommission />;
}

function BrokerView() {
  const t = useT();
  const data = useCrmData<BrokerCommission>("/api/v1/crm/commission?all=1");
  if (data.error) return <LoadError message={data.error} />;
  if (!data.data) return <Loading />;
  const b = data.data.balance;
  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        <T>{"Commission from every developer you sell for. Developers pay you directly."}</T>
      </p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={t("Earned")} value={money(b.earned)} icon={HandCoins} />
        <StatCard label={t("Paid out")} value={money(b.paid + b.advances)} icon={HandCoins} />
        <StatCard label={t("Clawed back")} value={money(b.clawedBack)} icon={HandCoins} />
        <StatCard label={t("Still owed")} value={money(b.owed)} icon={HandCoins} />
      </div>
      <Entries entries={data.data.entries.map((e) => ({ ...e, name: "", reservationId: "" }))} />
    </div>
  );
}

function TeamCommission() {
  const crm = useCrm();
  const t = useT();
  const data = useCrmData<{ people: CommissionPerson[]; entries: CommissionEntry[] }>(
    crm.api("/commission"),
  );
  const [paying, setPaying] = useState<{
    person: CommissionPerson;
    kind: "payout" | "advance";
  } | null>(null);
  if (data.error) return <LoadError message={data.error} />;
  if (!data.data) return <Loading />;
  const mayPay = crm.seesMoney;
  return (
    <div className="space-y-5">
      <Section
        title="People"
        description="Payouts are approved by the developer; developers record advances."
      >
        {data.data.people.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            <T>{"No commission yet."}</T>
          </p>
        ) : (
          <>
            <ul className="divide-y divide-border text-sm sm:hidden">
              {data.data.people.map((p) => (
                <li key={p.userId} className="py-3">
                  <div className="font-medium">{p.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {t(p.party === "broker" ? "Broker" : "Sales agent")}
                  </div>
                  <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1">
                    {(
                      [
                        ["Earned", p.earned],
                        ["Advances", p.advances],
                        ["Paid out", p.paid],
                        ["Clawed back", p.clawedBack],
                        ["Still owed", p.owed],
                      ] as const
                    ).map(([label, value]) => (
                      <div key={label} className="flex min-w-0 justify-between gap-2">
                        <dt className="text-muted-foreground">{t(label)}</dt>
                        <dd className={label === "Still owed" ? "font-medium" : undefined}>
                          {money(value)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  {(mayPay && p.owed > 0) || crm.isDeveloper ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {mayPay && p.owed > 0 && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setPaying({ person: p, kind: "payout" })}
                        >
                          <T>{crm.isDeveloper ? "Pay out" : "Ask to pay out"}</T>
                        </Button>
                      )}
                      {crm.isDeveloper && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setPaying({ person: p, kind: "advance" })}
                        >
                          <T>{"Advance"}</T>
                        </Button>
                      )}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full min-w-[40rem] text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="py-1 pr-3 font-medium">{t("Name")}</th>
                    <th className="py-1 pr-3 text-right font-medium">{t("Earned")}</th>
                    <th className="py-1 pr-3 text-right font-medium">{t("Advances")}</th>
                    <th className="py-1 pr-3 text-right font-medium">{t("Paid out")}</th>
                    <th className="py-1 pr-3 text-right font-medium">{t("Clawed back")}</th>
                    <th className="py-1 pr-3 text-right font-medium">{t("Still owed")}</th>
                    <th className="py-1" />
                  </tr>
                </thead>
                <tbody>
                  {data.data.people.map((p) => (
                    <tr key={p.userId} className="border-t border-border">
                      <td className="py-1.5 pr-3">
                        {p.name}
                        <span className="block text-xs text-muted-foreground">
                          {t(p.party === "broker" ? "Broker" : "Sales agent")}
                        </span>
                      </td>
                      <td className="py-1.5 pr-3 text-right">{money(p.earned)}</td>
                      <td className="py-1.5 pr-3 text-right">{money(p.advances)}</td>
                      <td className="py-1.5 pr-3 text-right">{money(p.paid)}</td>
                      <td className="py-1.5 pr-3 text-right">{money(p.clawedBack)}</td>
                      <td className="py-1.5 pr-3 text-right font-medium">{money(p.owed)}</td>
                      <td className="py-1.5 text-right">
                        <div className="flex justify-end gap-1">
                          {mayPay && p.owed > 0 && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setPaying({ person: p, kind: "payout" })}
                            >
                              <T>{crm.isDeveloper ? "Pay out" : "Ask to pay out"}</T>
                            </Button>
                          )}
                          {crm.isDeveloper && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setPaying({ person: p, kind: "advance" })}
                            >
                              <T>{"Advance"}</T>
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Section>
      <Entries entries={data.data.entries} />
      {paying && (
        <PayDialog
          person={paying.person}
          kind={paying.kind}
          onClose={() => setPaying(null)}
          onSaved={() => {
            setPaying(null);
            data.reload();
          }}
        />
      )}
    </div>
  );
}

function Entries({
  entries,
}: {
  entries: (Omit<CommissionEntry, "userId" | "step" | "type"> & { type: string })[];
}) {
  const crm = useCrm();
  const t = useT();
  return (
    <Section title="History">
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          <T>{"Nothing yet."}</T>
        </p>
      ) : (
        <ul className="divide-y divide-border text-sm">
          {entries.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
              <span className="min-w-0">
                {t(TYPE_LABELS[e.type] ?? e.type)}
                {e.name && ` · ${e.name}`}
                <span className="text-muted-foreground">
                  {" "}
                  · {[e.projectName, day(e.at)].filter(Boolean).join(" · ")}
                </span>
                {e.note && <span className="block text-xs text-muted-foreground">{e.note}</span>}
              </span>
              <span className="flex items-center gap-2">
                {e.reservationId && crm.me.kind !== "broker" && (
                  <Link
                    className="text-xs text-primary hover:underline"
                    href={crm.href(`/bookings/${e.reservationId}`)}
                  >
                    {t("Booking")}
                  </Link>
                )}
                <span className={e.type === "earned" ? "font-medium" : "text-muted-foreground"}>
                  {money(e.amount)}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function PayDialog({
  person,
  kind,
  onClose,
  onSaved,
}: {
  person: CommissionPerson;
  kind: "payout" | "advance";
  onClose: () => void;
  onSaved: () => void;
}) {
  const crm = useCrm();
  const t = useT();
  const { busy, run } = useAction();
  const [amount, setAmount] = useState(kind === "payout" ? String(person.owed) : "");
  const [note, setNote] = useState("");
  return (
    <FormDialog
      open
      title={kind === "payout" ? "Pay out commission" : "Record an advance"}
      description={t(
        kind === "payout"
          ? "{name} is owed {amount}. The developer approves the payout."
          : "An advance is taken off what {name} earns later.",
        { name: person.name, amount: money(person.owed) },
      )}
      onClose={onClose}
      busy={busy}
      submitLabel={kind === "payout" && !crm.isDeveloper ? "Send for approval" : "Save"}
      onSubmit={() =>
        void run(
          async () => {
            const saved = await crmSend<{ id?: string }>(
              crm.api("/commission"),
              kind === "payout"
                ? {
                    action: "payout",
                    userId: person.userId,
                    amount: Number(amount),
                    note: note || undefined,
                  }
                : {
                    action: "advance",
                    userId: person.userId,
                    party: person.party,
                    amount: Number(amount),
                    note: note || undefined,
                  },
            );
            // The developer's own payout needs no second step: it is approved at once.
            if (kind === "payout" && crm.isDeveloper && saved?.id) {
              await crmSend(crm.api(`/approvals/${saved.id}`), { action: "approve" });
            }
            onSaved();
          },
          kind === "advance"
            ? "Advance recorded"
            : crm.isDeveloper
              ? "Payout recorded"
              : "Sent to the developer for approval",
        )
      }
    >
      <Field label="Amount">
        <Input {...amountProps} value={amount} onChange={(e) => setAmount(e.target.value)} />
      </Field>
      <Field label="Note (optional)">
        <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </FormDialog>
  );
}
