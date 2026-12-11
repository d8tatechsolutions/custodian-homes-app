"use client";

import { Banknote, Building, CalendarCheck, Users } from "lucide-react";
import { useState } from "react";
import { LoadError } from "@/components/common/LoadError";
import { StatCard } from "@/components/StatCard";
import { Input } from "@/components/ui/input";
import { LEAD_SOURCE_LABELS } from "@/lib/crm/lead-rules";
import type { SalesReport } from "@/lib/crm/reports";
import { useLanguage, useT } from "@/lib/i18n/client";
import { formatDateIn } from "@/lib/i18n/dates";
import { todayEat, useCrm, useCrmData } from "./crm-client";
import { Choice, Field, Loading, money, Section } from "./crm-ui";

/** Sales report for a period: funnel, sources, stock, bookings, collections and people. */
export function ReportsView() {
  const crm = useCrm();
  const t = useT();
  const language = useLanguage();
  const [from, setFrom] = useState(todayEat(-30));
  const [to, setTo] = useState(todayEat());
  const [project, setProject] = useState("all");
  const report = useCrmData<SalesReport>(
    crm.api("/reports", { from, to, project: project === "all" ? undefined : project }),
  );
  const r = report.data;
  const top = r ? Math.max(1, ...r.funnel.map((f) => f.count)) : 1;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <Field label="From" className="w-40">
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="To" className="w-40">
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        {crm.me.projects.length > 1 && (
          <Field label="Project" className="w-48">
            <Choice
              value={project}
              onChange={setProject}
              options={[
                ["all", "All projects"],
                ...crm.me.projects.map((p) => [p.id, p.name] as const),
              ]}
            />
          </Field>
        )}
      </div>
      {report.error ? (
        <LoadError message={report.error} />
      ) : !r ? (
        <Loading />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard
              label={t("New leads")}
              value={r.funnel.reduce((sum, stage) => sum + stage.count, 0)}
              icon={Users}
            />
            <StatCard
              label={t("Bookings")}
              value={r.bookings.count}
              hint={money(r.bookings.value)}
              icon={CalendarCheck}
            />
            <StatCard
              label={t("Sold")}
              value={r.sold.count}
              hint={money(r.sold.value)}
              icon={Building}
            />
            {r.collections && (
              <StatCard
                label={t("Collected")}
                value={money(r.collections.received)}
                hint={
                  r.collections.receipts === 1
                    ? t("1 receipt")
                    : t("{count} receipts", { count: r.collections.receipts })
                }
                icon={Banknote}
              />
            )}
          </div>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Section title="Lead funnel">
              <ul className="space-y-2 text-sm">
                {r.funnel.map((f) => (
                  <li key={f.stage}>
                    <div className="flex justify-between">
                      <span>{t(f.label)}</span>
                      <span className="font-medium">{f.count}</span>
                    </div>
                    <div className="mt-1 h-1.5 rounded-full bg-muted">
                      <div
                        className="h-1.5 rounded-full bg-primary"
                        style={{ width: `${(f.count / top) * 100}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </Section>
            <Section title="Where leads came from">
              <ul className="divide-y divide-border text-sm">
                {r.sources.map((s) => (
                  <li key={s.source} className="flex justify-between gap-2 py-1.5">
                    <span>
                      {t(
                        LEAD_SOURCE_LABELS[s.source as keyof typeof LEAD_SOURCE_LABELS] ?? s.source,
                      )}
                    </span>
                    <span>
                      {s.leads === 1
                        ? t("1 lead · {booked} booked", { booked: s.booked })
                        : t("{leads} leads · {booked} booked", {
                            leads: s.leads,
                            booked: s.booked,
                          })}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          </div>
          {r.forecast && (
            <Section title="Sales forecast">
              <ul className="divide-y divide-border text-sm">
                {r.forecast.months.map((m) => (
                  <li key={m.month} className="flex justify-between gap-3 py-1.5">
                    <span className="capitalize">
                      {formatDateIn(language, new Date(`${m.month}-01T00:00:00Z`), {
                        month: "long",
                        year: "numeric",
                        timeZone: "UTC",
                      })}
                    </span>
                    <span className="tabular-nums">{money(m.expected)}</span>
                  </li>
                ))}
                <li className="flex justify-between gap-3 py-1.5 font-medium">
                  <span>{t("Instalments due in 6 months")}</span>
                  <span className="tabular-nums">{money(r.forecast.expectedTotal)}</span>
                </li>
              </ul>
              <p className="mt-2 text-sm text-muted-foreground">
                {r.forecast.bookingRate === null
                  ? t(
                      "{count} open leads. A booking forecast appears once enough leads have finished.",
                      { count: r.forecast.openLeads },
                    )
                  : t(
                      "{count} open leads. At last year's rate of {rate}%, about {bookings} may book, worth about {value}.",
                      {
                        count: r.forecast.openLeads,
                        rate: Math.round(r.forecast.bookingRate * 100),
                        bookings: r.forecast.likelyBookings ?? 0,
                        value: money(r.forecast.likelyValue ?? 0),
                      },
                    )}
              </p>
            </Section>
          )}
          <Section title="Stock now">
            <p className="text-sm">
              {t(
                "{available} available · {held} held · {booked} booked · {sold} sold · {off} off sale · {total} in all",
                {
                  available: r.stock.available,
                  held: r.stock.held,
                  booked: r.stock.booked,
                  sold: r.stock.sold,
                  off: r.stock.offSale + r.stock.allocated,
                  total: r.stock.total,
                },
              )}
            </p>
            {r.bookings.cancelled > 0 && (
              <p className="mt-1 text-sm text-muted-foreground">
                {r.bookings.cancelled === 1
                  ? t("1 booking cancelled in this period")
                  : t("{count} bookings cancelled in this period", { count: r.bookings.cancelled })}
              </p>
            )}
          </Section>
          <Section title="Team results">
            {r.people.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("Nothing in this period.")}</p>
            ) : (
              <>
                {/* Phones: one card per person, every figure labelled. */}
                <ul className="divide-y divide-border text-sm sm:hidden">
                  {r.people.map((p) => (
                    <li key={p.userId} className="py-2">
                      <p className="font-medium">{p.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {t(p.kind === "broker" ? "Broker" : "Sales agent")}
                      </p>
                      <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5">
                        {(
                          [
                            ["Leads", String(p.leads)],
                            ["Site visits", String(p.siteVisits)],
                            ["Bookings", String(p.bookings)],
                            ["Sales", String(p.sales)],
                            ["Value", money(p.value)],
                            ...(p.commission !== null
                              ? ([["Commission", money(p.commission)]] as const)
                              : []),
                          ] as const
                        ).map(([label, value]) => (
                          <div key={label} className="flex justify-between gap-2">
                            <dt className="text-muted-foreground">{t(label)}</dt>
                            <dd className="text-right">{value}</dd>
                          </div>
                        ))}
                      </dl>
                    </li>
                  ))}
                </ul>
                <div className="hidden overflow-x-auto sm:block">
                  <table className="w-full min-w-[36rem] text-sm">
                    <thead className="text-left text-xs text-muted-foreground">
                      <tr>
                        <th className="py-1 pr-3 font-medium">{t("Name")}</th>
                        <th className="py-1 pr-3 text-right font-medium">{t("Leads")}</th>
                        <th className="py-1 pr-3 text-right font-medium">{t("Site visits")}</th>
                        <th className="py-1 pr-3 text-right font-medium">{t("Bookings")}</th>
                        <th className="py-1 pr-3 text-right font-medium">{t("Sales")}</th>
                        <th className="py-1 pr-3 text-right font-medium">{t("Value")}</th>
                        {r.people.some((p) => p.commission !== null) && (
                          <th className="py-1 text-right font-medium">{t("Commission")}</th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {r.people.map((p) => (
                        <tr key={p.userId} className="border-t border-border">
                          <td className="py-1.5 pr-3">
                            {p.name}
                            <span className="block text-xs text-muted-foreground">
                              {t(p.kind === "broker" ? "Broker" : "Sales agent")}
                            </span>
                          </td>
                          <td className="py-1.5 pr-3 text-right">{p.leads}</td>
                          <td className="py-1.5 pr-3 text-right">{p.siteVisits}</td>
                          <td className="py-1.5 pr-3 text-right">{p.bookings}</td>
                          <td className="py-1.5 pr-3 text-right">{p.sales}</td>
                          <td className="py-1.5 pr-3 text-right">{money(p.value)}</td>
                          {p.commission !== null && (
                            <td className="py-1.5 text-right">{money(p.commission)}</td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Section>
        </>
      )}
    </div>
  );
}
