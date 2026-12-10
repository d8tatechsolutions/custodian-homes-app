"use client";

import { Copy, Settings2, Tags } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { LoadError } from "@/components/common/LoadError";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { GridUnit, SalesSettings, StockView } from "@/lib/crm/stock";
import {
  ALLOCATION_BUCKETS,
  ALLOCATION_LABELS,
  PLAN_LABELS,
  PLAN_TYPES,
  type PlanType,
  SALE_STATE_LABELS,
  type SaleState,
} from "@/lib/crm/stock-rules";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { ClientPicker, clientIdOf, type PickedClient } from "./ClientPicker";
import { crmSend, useCrm, useCrmData } from "./crm-client";
import {
  amountProps,
  Choice,
  dayTime,
  Facts,
  Field,
  FormDialog,
  Loading,
  money,
  Pill,
  Section,
  useAction,
} from "./crm-ui";
import { copyLink } from "./ProjectsView";

type Stock = StockView & { link: string };

const STATE_STYLE: Record<SaleState, string> = {
  available: "border-success/50 bg-success/10",
  held: "border-warning/60 bg-warning/10",
  reserved: "border-primary/50 bg-primary/10",
  sold: "border-border bg-muted text-muted-foreground",
  blocked: "border-dashed border-border bg-background text-muted-foreground",
  withheld: "border-dashed border-border bg-background text-muted-foreground",
  allocated: "border-dashed border-foreground/30 bg-background text-muted-foreground",
};

/** One project's units by block and floor, with holds, bookings, prices and rules. */
export function ProjectView({ id }: { id?: string }) {
  const crm = useCrm();
  const t = useT();
  const stock = useCrmData<Stock>(id ? crm.api(`/projects/${id}`) : null);
  const [block, setBlock] = useState("all");
  const [open, setOpen] = useState<GridUnit | null>(null);
  const [booking, setBooking] = useState<GridUnit | null>(null);
  const [prices, setPrices] = useState(false);
  const [settings, setSettings] = useState(false);
  const typeLabel = (row: { type: string; beds: number }) =>
    row.type
      ? t(row.type)
      : row.beds === 1
        ? t("1 bedroom")
        : row.beds > 1
          ? t("{n} bedrooms", { n: row.beds })
          : t("Other");

  const blocks = useMemo(() => {
    const units = stock.data?.units ?? [];
    const map = new Map<string, Map<number, GridUnit[]>>();
    for (const u of units) {
      const floors = map.get(u.block) ?? new Map<number, GridUnit[]>();
      floors.set(u.floorLevel, [...(floors.get(u.floorLevel) ?? []), u]);
      map.set(u.block, floors);
    }
    return [...map.entries()].map(([name, floors]) => ({
      name,
      floors: [...floors.entries()]
        .sort((a, b) => b[0] - a[0])
        .map(([level, list]) => ({ level, label: list[0]?.floor ?? String(level), units: list })),
    }));
  }, [stock.data]);

  if (stock.error) return <LoadError message={stock.error} />;
  if (!stock.data) return <Loading />;
  const data = stock.data;
  const shown = block === "all" ? blocks : blocks.filter((b) => b.name === block);
  const mayRequestPrices = crm.me.kind === "staff" && crm.can("bookings_make");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl">{data.project.name}</h2>
          <p className="text-sm text-muted-foreground">
            {t("{available} of {total} units available", {
              available: data.totals.available,
              total: data.totals.total,
            })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            className="rounded-full"
            onClick={() => void copyLink(data.link, t)}
          >
            <Copy className="h-4 w-4" />
            <T>{crm.me.kind === "broker" ? "Copy my link" : "Copy project link"}</T>
          </Button>
          {(crm.isDeveloper || mayRequestPrices) && (
            <Button
              size="sm"
              variant="outline"
              className="rounded-full"
              onClick={() => setPrices(true)}
            >
              <Tags className="h-4 w-4" />
              <T>{crm.isDeveloper ? "Prices" : "Ask for a price change"}</T>
            </Button>
          )}
          {crm.isDeveloper && (
            <Button
              size="sm"
              variant="outline"
              className="rounded-full"
              onClick={() => setSettings(true)}
            >
              <Settings2 className="h-4 w-4" />
              <T>{"Sales rules"}</T>
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {blocks.length > 1 && (
          <Choice
            className="w-48"
            value={block}
            onChange={setBlock}
            ariaLabel="Block"
            options={[
              ["all", "All blocks"],
              ...blocks.map((b) => [b.name, b.name || "—"] as const),
            ]}
          />
        )}
        <ul className="flex flex-wrap gap-2 text-xs">
          {(Object.keys(SALE_STATE_LABELS) as SaleState[]).map((s) => (
            <li key={s} className={cn("rounded-md border px-2 py-0.5", STATE_STYLE[s])}>
              {t(SALE_STATE_LABELS[s])}
            </li>
          ))}
        </ul>
      </div>

      {shown.map((b) => (
        <Section key={b.name || "main"} title={b.name || "Units"}>
          <div className="space-y-3">
            {b.floors.map((f) => (
              <div key={f.level} className="grid grid-cols-1 gap-2 sm:grid-cols-[8rem_1fr]">
                <p className="text-xs font-medium text-muted-foreground sm:pt-2">{t(f.label)}</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                  {f.units.map((u) => (
                    <button
                      key={u.unitId}
                      type="button"
                      onClick={() => setOpen(u)}
                      className={cn(
                        "rounded-lg border p-2 text-left text-xs transition hover:ring-2 hover:ring-ring",
                        u.state ? STATE_STYLE[u.state] : "border-dashed border-border opacity-60",
                      )}
                    >
                      <span className="block truncate text-sm font-medium">{u.name}</span>
                      <span className="block truncate">
                        {u.price ? money(u.price) : t("No price")}
                      </span>
                      <span className="block truncate text-muted-foreground">
                        {u.state ? t(SALE_STATE_LABELS[u.state]) : t("Not for sale")}
                        {u.hold?.mine ? ` · ${t("Mine")}` : ""}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Section>
      ))}

      {data.typology.length > 0 && (
        <Section title="Unit types">
          <ul className="divide-y divide-border text-sm sm:hidden">
            {data.typology.map((row) => (
              <li key={`${row.type}|${row.beds}`} className="py-2">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-medium">{typeLabel(row)}</span>
                  <span className="text-muted-foreground">
                    {row.minPrice === row.maxPrice
                      ? money(row.minPrice)
                      : `${money(row.minPrice)} – ${money(row.maxPrice)}`}
                  </span>
                </div>
                <dl className="mt-1 grid grid-cols-5 gap-1 text-xs">
                  {(
                    [
                      ["Available", row.available],
                      ["Held", row.held],
                      ["Booked", row.booked],
                      ["Sold", row.sold],
                      ["Total", row.total],
                    ] as const
                  ).map(([label, value]) => (
                    <div key={label} className="min-w-0">
                      <dt className="truncate text-muted-foreground">{t(label)}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full min-w-[32rem] text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-1 pr-3 font-medium">{t("Type")}</th>
                  <th className="py-1 pr-3 font-medium">{t("Price")}</th>
                  <th className="py-1 pr-3 font-medium">{t("Available")}</th>
                  <th className="py-1 pr-3 font-medium">{t("Held")}</th>
                  <th className="py-1 pr-3 font-medium">{t("Booked")}</th>
                  <th className="py-1 pr-3 font-medium">{t("Sold")}</th>
                  <th className="py-1 font-medium">{t("Total")}</th>
                </tr>
              </thead>
              <tbody>
                {data.typology.map((row) => (
                  <tr key={`${row.type}|${row.beds}`} className="border-t border-border">
                    <td className="py-1.5 pr-3">{typeLabel(row)}</td>
                    <td className="py-1.5 pr-3">
                      {row.minPrice === row.maxPrice
                        ? money(row.minPrice)
                        : `${money(row.minPrice)} – ${money(row.maxPrice)}`}
                    </td>
                    <td className="py-1.5 pr-3">{row.available}</td>
                    <td className="py-1.5 pr-3">{row.held}</td>
                    <td className="py-1.5 pr-3">{row.booked}</td>
                    <td className="py-1.5 pr-3">{row.sold}</td>
                    <td className="py-1.5">{row.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}

      {open && (
        <UnitDialog
          projectId={data.project.id}
          unit={open}
          settings={data.project.settings}
          onClose={() => setOpen(null)}
          onBook={() => {
            setBooking(open);
            setOpen(null);
          }}
          onChanged={() => {
            setOpen(null);
            stock.reload();
          }}
        />
      )}
      {booking && (
        <BookingDialog
          projectId={data.project.id}
          unit={booking}
          onClose={() => setBooking(null)}
        />
      )}
      {prices && (
        <PricesDialog
          projectId={data.project.id}
          units={data.units}
          onClose={() => setPrices(false)}
          onSaved={() => {
            setPrices(false);
            stock.reload();
          }}
        />
      )}
      {settings && (
        <SettingsDialog
          stock={data}
          onClose={() => setSettings(false)}
          onSaved={() => {
            setSettings(false);
            stock.reload();
            crm.reload();
          }}
        />
      )}
    </div>
  );
}

type UnitAction = "hold" | "off_sale" | "allocate" | "request_release" | "request_discount" | null;

function UnitDialog({
  projectId,
  unit,
  settings,
  onClose,
  onBook,
  onChanged,
}: {
  projectId: string;
  unit: GridUnit;
  settings: SalesSettings;
  onClose: () => void;
  onBook: () => void;
  onChanged: () => void;
}) {
  const crm = useCrm();
  const t = useT();
  const { busy, run } = useAction();
  const [action, setAction] = useState<UnitAction>(null);
  const [client, setClient] = useState<PickedClient>(null);
  const [reason, setReason] = useState("");
  const [offState, setOffState] = useState<"blocked" | "withheld">("blocked");
  const [bucket, setBucket] = useState<string>("landowner");
  const [party, setParty] = useState("");
  const [discount, setDiscount] = useState("");

  const url = crm.api(`/projects/${projectId}/units/${unit.unitId}`);
  const post = (body: unknown, done: string) =>
    run(async () => {
      await crmSend(url, body);
      onChanged();
    }, done);

  const state = unit.state;
  const mayHold = crm.can("units_hold") && (crm.me.kind !== "broker" || settings.brokersMayHold);
  const mayBook = crm.can("bookings_make");
  const heldByMe = Boolean(unit.hold?.mine);

  const submit = async () => {
    if (action === "hold") {
      await run(async () => {
        const clientId = await clientIdOf(crm.api("/clients"), client);
        await crmSend(url, { action: "hold", clientId });
        onChanged();
      }, "Unit held");
    } else if (action === "off_sale") {
      await post({ action: "off_sale", state: offState, reason }, "Saved");
    } else if (action === "allocate") {
      await post({ action: "allocate", bucket, party }, "Unit allocated");
    } else if (action === "request_release") {
      await post({ action: "request_release", reason }, "Sent to the developer for approval");
    } else if (action === "request_discount") {
      await run(async () => {
        const clientId = client ? await clientIdOf(crm.api("/clients"), client) : undefined;
        await crmSend(url, {
          action: "request_discount",
          discountPercent: Number(discount),
          clientId,
          reason,
        });
        onChanged();
      }, "Sent to the developer for approval");
    }
  };

  if (action) {
    const titles: Record<Exclude<UnitAction, null>, string> = {
      hold: "Hold for a client",
      off_sale: "Take off sale",
      allocate: "Allocate the unit",
      request_release: "Ask to release the unit",
      request_discount: "Ask for a discount",
    };
    return (
      <FormDialog
        open
        title={titles[action]}
        description={
          action === "hold"
            ? t("The hold lasts {hours} hours, then the unit is available again.", {
                hours: settings.holdHours,
              })
            : undefined
        }
        onClose={() => setAction(null)}
        onSubmit={() => void submit()}
        busy={busy}
        submitLabel={action.startsWith("request") ? "Send for approval" : "Save"}
      >
        {(action === "hold" || action === "request_discount") && (
          <Field label={action === "hold" ? "Client" : "Client (optional)"}>
            <ClientPicker value={client} onChange={setClient} />
          </Field>
        )}
        {action === "off_sale" && (
          <Field label="Why is it off sale?">
            <Choice
              value={offState}
              onChange={(v) => setOffState(v as "blocked" | "withheld")}
              options={[
                ["blocked", "Blocked (not for sale for now)"],
                ["withheld", "Withheld (kept back by the developer)"],
              ]}
            />
          </Field>
        )}
        {action === "allocate" && (
          <>
            <Field label="Allocated to">
              <Choice
                value={bucket}
                onChange={setBucket}
                options={ALLOCATION_BUCKETS.map((b) => [b, ALLOCATION_LABELS[b]] as const)}
              />
            </Field>
            <Field label="Name of the party">
              <Input value={party} onChange={(e) => setParty(e.target.value)} />
            </Field>
          </>
        )}
        {action === "request_discount" && (
          <Field label="Discount (%)">
            <Input
              {...amountProps}
              max={99}
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
            />
          </Field>
        )}
        {(action === "off_sale" ||
          action === "request_release" ||
          action === "request_discount") && (
          <Field label={action === "off_sale" ? "Note (optional)" : "Reason"}>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} />
          </Field>
        )}
      </FormDialog>
    );
  }

  const buttons: React.ReactNode[] = [];
  if (state === "available") {
    if (mayBook)
      buttons.push(
        <Button key="book" onClick={onBook}>
          <T>{"Book"}</T>
        </Button>,
      );
    if (mayHold)
      buttons.push(
        <Button key="hold" variant="outline" onClick={() => setAction("hold")}>
          <T>{"Hold"}</T>
        </Button>,
      );
    if (crm.me.kind === "staff" && mayBook)
      buttons.push(
        <Button key="disc" variant="outline" onClick={() => setAction("request_discount")}>
          <T>{"Ask for a discount"}</T>
        </Button>,
      );
    if (crm.isDeveloper) {
      buttons.push(
        <Button key="off" variant="outline" onClick={() => setAction("off_sale")}>
          <T>{"Take off sale"}</T>
        </Button>,
        <Button key="alloc" variant="outline" onClick={() => setAction("allocate")}>
          <T>{"Allocate"}</T>
        </Button>,
      );
    }
  }
  if (state === "held" && (heldByMe || crm.isDeveloper)) {
    if (mayBook)
      buttons.push(
        <Button key="book" onClick={onBook}>
          <T>{"Book"}</T>
        </Button>,
      );
    buttons.push(
      <Button
        key="release"
        variant="outline"
        disabled={busy}
        onClick={() => void post({ action: "release" }, "Hold released")}
      >
        <T>{"Release hold"}</T>
      </Button>,
    );
  }
  if ((state === "blocked" || state === "withheld") && crm.isDeveloper) {
    buttons.push(
      <Button
        key="back"
        disabled={busy}
        onClick={() => void post({ action: "off_sale", state: "available" }, "Back on sale")}
      >
        <T>{"Put back on sale"}</T>
      </Button>,
    );
  }
  if (state === "allocated") {
    if (crm.isDeveloper)
      buttons.push(
        <Button
          key="rel"
          disabled={busy}
          onClick={() => void post({ action: "release_allocation" }, "Back on sale")}
        >
          <T>{"Release to sale"}</T>
        </Button>,
      );
    else if (crm.me.kind === "staff")
      buttons.push(
        <Button key="ask" variant="outline" onClick={() => setAction("request_release")}>
          <T>{"Ask to release"}</T>
        </Button>,
      );
  }
  if (
    (state === "reserved" || state === "sold") &&
    unit.reservationId &&
    crm.me.kind !== "broker"
  ) {
    buttons.push(
      <Button key="open" asChild>
        <Link href={crm.href(`/bookings/${unit.reservationId}`)}>
          <T>{"Open the booking"}</T>
        </Link>
      </Button>,
    );
  }

  const rows: [string, React.ReactNode][] = [
    [
      "Status",
      state ? (
        <Pill key="status" status={state} label={SALE_STATE_LABELS[state]} />
      ) : (
        t("Not for sale")
      ),
    ],
    ["Price", money(unit.price)],
    ["Type", t(unit.kind)],
    ["Floor", t(unit.floor)],
  ];
  if (unit.listPrice && unit.price && unit.listPrice !== unit.price)
    rows.push(["List price", money(unit.listPrice)]);
  if (unit.beds) rows.push(["Bedrooms", unit.beds]);
  if (unit.area) rows.push(["Area", `${unit.area} m²`]);
  if (unit.hold) {
    rows.push(["Held by", unit.hold.byName || "—"]);
    if (unit.hold.clientName) rows.push(["For", unit.hold.clientName]);
    rows.push(["Hold ends", dayTime(unit.hold.until)]);
  }
  if (unit.offSaleReason) rows.push(["Note", unit.offSaleReason]);
  if (unit.allocation) {
    rows.push([
      "Allocated to",
      `${t(ALLOCATION_LABELS[unit.allocation.bucket])} · ${unit.allocation.party}`,
    ]);
  }
  if (unit.buyerName) rows.push(["Buyer", unit.buyerName]);

  return (
    <FormDialog
      open
      title={unit.name}
      description={unit.block || undefined}
      onClose={onClose}
      onSubmit={onClose}
      submitLabel="Close"
    >
      <Facts rows={rows} />
      {buttons.length > 0 && <div className="flex flex-wrap gap-2">{buttons}</div>}
    </FormDialog>
  );
}

interface ApprovalItem {
  id: string;
  kind: string;
  status: string;
  unitId: string;
  applied: boolean;
  payload: { discountPercent?: number };
  clientName: string;
}

function BookingDialog({
  projectId,
  unit,
  onClose,
}: {
  projectId: string;
  unit: GridUnit;
  onClose: () => void;
}) {
  const crm = useCrm();
  const t = useT();
  const router = useRouter();
  const { busy, run } = useAction();
  const [client, setClient] = useState<PickedClient>(null);
  const [plan, setPlan] = useState<PlanType>("instalments");
  const [instalments, setInstalments] = useState("12");
  const [everyMonths, setEveryMonths] = useState("1");
  const [balanceDays, setBalanceDays] = useState("90");
  const [stages, setStages] = useState([
    { label: "Foundation", percent: "30" },
    { label: "Roofing", percent: "40" },
    { label: "Completion", percent: "30" },
  ]);
  const [discountId, setDiscountId] = useState("none");
  const [agent, setAgent] = useState(
    crm.me.kind === "staff" && crm.me.title === "sales" ? crm.me.userId : "none",
  );
  const [note, setNote] = useState("");
  const approvals = useCrmData<ApprovalItem[]>(
    crm.me.kind === "broker" ? null : crm.api("/approvals", { status: "decided" }),
  );
  const discounts = (approvals.data ?? []).filter(
    (a) =>
      a.kind === "discount" && a.status === "approved" && !a.applied && a.unitId === unit.unitId,
  );
  const agents = crm.me.team.filter((m) => m.title === "sales");

  const submit = () =>
    run(async () => {
      const body: Record<string, unknown> = {
        developmentId: projectId,
        unitId: unit.unitId,
        planType: plan,
        note: note || undefined,
      };
      if (!client) throw new Error("Choose the client");
      if ("name" in client) body.clientId = client.id;
      else body.client = { ...client.client, email: client.client.email || undefined };
      if (plan === "instalments") {
        body.instalments = Number(instalments);
        body.everyMonths = Number(everyMonths);
      } else if (plan === "stages") {
        body.stages = stages.map((s) => ({ label: s.label, percent: Number(s.percent) }));
      } else {
        body.balanceDays = Number(balanceDays);
      }
      if (discountId !== "none") body.discountApprovalId = discountId;
      if (crm.isDeveloper && agent !== "none") body.agentUserId = agent;
      const saved = await crmSend<{ id: string }>(crm.api("/bookings"), body);
      router.push(crm.href(`/bookings/${saved.id}`));
    }, "Booked");

  const stageTotal = stages.reduce((sum, s) => sum + (Number(s.percent) || 0), 0);
  return (
    <FormDialog
      open
      title={t("Book {unit}", { unit: unit.name })}
      description={t("Price {price}. The deposit and plan follow the project's terms.", {
        price: money(unit.price),
      })}
      onClose={onClose}
      onSubmit={() => void submit()}
      busy={busy}
      submitLabel="Book"
    >
      <Field label="Client">
        <ClientPicker value={client} onChange={setClient} />
      </Field>
      <Field label="Payment plan">
        <Choice
          value={plan}
          onChange={(v) => setPlan(v as PlanType)}
          options={PLAN_TYPES.map((p) => [p, PLAN_LABELS[p]] as const)}
        />
      </Field>
      {plan === "instalments" && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Instalments">
            <Input
              type="number"
              min={1}
              max={120}
              value={instalments}
              onChange={(e) => setInstalments(e.target.value)}
            />
          </Field>
          <Field label="Every (months)">
            <Input
              type="number"
              min={1}
              max={12}
              value={everyMonths}
              onChange={(e) => setEveryMonths(e.target.value)}
            />
          </Field>
        </div>
      )}
      {plan === "stages" && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            {t("Shares of the balance after the deposit: {total}% of 100%", { total: stageTotal })}
          </p>
          {stages.map((s, i) => (
            <div key={i} className="grid grid-cols-[1fr_5rem_auto] gap-2">
              <Input
                aria-label={t("Stage")}
                value={s.label}
                onChange={(e) =>
                  setStages(stages.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))
                }
              />
              <Input
                aria-label={t("Percent")}
                {...amountProps}
                value={s.percent}
                onChange={(e) =>
                  setStages(stages.map((x, j) => (j === i ? { ...x, percent: e.target.value } : x)))
                }
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={stages.length === 1}
                onClick={() => setStages(stages.filter((_, j) => j !== i))}
              >
                <T>{"Remove"}</T>
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setStages([...stages, { label: "", percent: "" }])}
          >
            <T>{"Add a stage"}</T>
          </Button>
        </div>
      )}
      {(plan === "cash" || plan === "bank") && (
        <Field label="Balance due after (days)">
          <Input
            type="number"
            min={1}
            max={730}
            value={balanceDays}
            onChange={(e) => setBalanceDays(e.target.value)}
          />
        </Field>
      )}
      {discounts.length > 0 && (
        <Field label="Approved discount">
          <Choice
            value={discountId}
            onChange={setDiscountId}
            options={[
              ["none", "No discount"],
              ...discounts.map(
                (d) =>
                  [
                    d.id,
                    `${d.payload.discountPercent ?? 0}%${d.clientName ? ` · ${d.clientName}` : ""}`,
                  ] as const,
              ),
            ]}
          />
        </Field>
      )}
      {crm.isDeveloper && agents.length > 0 && (
        <Field label="Sales agent credited">
          <Choice
            value={agent}
            onChange={setAgent}
            options={[["none", "No agent"], ...agents.map((a) => [a.id, a.name] as const)]}
          />
        </Field>
      )}
      <Field label="Note (optional)">
        <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </FormDialog>
  );
}

function PricesDialog({
  projectId,
  units,
  onClose,
  onSaved,
}: {
  projectId: string;
  units: GridUnit[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const crm = useCrm();
  const t = useT();
  const { busy, run } = useAction();
  const editable = units.filter(
    (u) =>
      u.state === null ||
      u.state === "available" ||
      u.state === "blocked" ||
      u.state === "withheld",
  );
  const [values, setValues] = useState<Record<string, string>>(
    Object.fromEntries(editable.map((u) => [u.unitId, u.listPrice ? String(u.listPrice) : ""])),
  );
  const [reason, setReason] = useState("");
  const [bulk, setBulk] = useState("");

  const changed = editable.filter(
    (u) => (values[u.unitId] ?? "") !== (u.listPrice ? String(u.listPrice) : ""),
  );
  const submit = () =>
    run(
      async () => {
        if (changed.length === 0) throw new Error("Change at least one price");
        await crmSend(crm.api(`/projects/${projectId}/prices`), {
          prices: changed.map((u) => ({
            unitId: u.unitId,
            price: values[u.unitId] ? Number(values[u.unitId]) : null,
          })),
          reason: reason || undefined,
        });
        onSaved();
      },
      crm.isDeveloper ? "Prices saved" : "Sent to the developer for approval",
    );

  return (
    <FormDialog
      open
      title={crm.isDeveloper ? "Prices" : "Ask for a price change"}
      description={t(
        crm.isDeveloper
          ? "Booked and sold units keep their price. Leave a price empty to take a unit off the list."
          : "The developer approves the new prices before they apply.",
      )}
      onClose={onClose}
      onSubmit={() => void submit()}
      busy={busy}
      submitLabel={crm.isDeveloper ? "Save prices" : "Send for approval"}
    >
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Change all by (%)" className="w-36">
          <Input type="number" step="0.1" value={bulk} onChange={(e) => setBulk(e.target.value)} />
        </Field>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            const pct = Number(bulk);
            if (!pct) return;
            setValues(
              Object.fromEntries(
                Object.entries(values).map(([k, v]) => [
                  k,
                  v ? String(Math.round(Number(v) * (1 + pct / 100))) : v,
                ]),
              ),
            );
          }}
        >
          <T>{"Apply"}</T>
        </Button>
      </div>
      <div className="max-h-[45dvh] space-y-2 overflow-y-auto pr-1">
        {editable.map((u) => (
          <div key={u.unitId} className="grid grid-cols-[1fr_9rem] items-center gap-2">
            <span className="truncate text-sm">
              {u.name}
              <span className="text-xs text-muted-foreground"> · {u.block}</span>
            </span>
            <Input
              aria-label={t("Price for {unit}", { unit: u.name })}
              {...amountProps}
              value={values[u.unitId] ?? ""}
              onChange={(e) => setValues({ ...values, [u.unitId]: e.target.value })}
            />
          </div>
        ))}
      </div>
      <Field label={crm.isDeveloper ? "Note (optional)" : "Reason"}>
        <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </FormDialog>
  );
}

function SettingsDialog({
  stock,
  onClose,
  onSaved,
}: {
  stock: Stock;
  onClose: () => void;
  onSaved: () => void;
}) {
  const crm = useCrm();
  const t = useT();
  const { busy, run } = useAction();
  const p = stock.project;
  const [s, setS] = useState<SalesSettings>(p.settings);
  const [zone, setZone] = useState(p.zone);
  const [pin, setPin] = useState({
    latitude: p.sitePin.latitude === null ? "" : String(p.sitePin.latitude),
    longitude: p.sitePin.longitude === null ? "" : String(p.sitePin.longitude),
    directions: p.sitePin.directions,
  });
  const [service, setService] = useState({
    ...p.serviceCharge,
    monthlyAmount: String(p.serviceCharge.monthlyAmount || ""),
  });
  const num = (v: string | number) => Number(v) || 0;
  const set = <K extends keyof SalesSettings>(key: K, value: SalesSettings[K]) =>
    setS({ ...s, [key]: value });
  const stepTotal = s.commissionSteps.reduce((sum, x) => sum + num(x.share), 0);

  const submit = () =>
    run(async () => {
      await crmSend(
        crm.api(`/projects/${p.id}/settings`),
        {
          zone,
          sitePin: {
            latitude: pin.latitude === "" ? null : Number(pin.latitude),
            longitude: pin.longitude === "" ? null : Number(pin.longitude),
            directions: pin.directions,
          },
          sales: {
            ...s,
            commissionSteps: s.commissionSteps.map((x) => ({
              trigger: x.trigger,
              paidPercent: num(x.paidPercent),
              share: num(x.share),
            })),
          },
          serviceCharge: {
            monthlyAmount: num(service.monthlyAmount),
            covers: service.covers,
            managedBy: service.managedBy,
            contactPhone: service.contactPhone,
            contactEmail: service.contactEmail,
          },
        },
        "PUT",
      );
      onSaved();
    }, "Sales rules saved");

  const numberField = (label: string, key: keyof SalesSettings, hint?: string) => (
    <Field label={label} hint={hint}>
      <Input
        type="number"
        min={0}
        value={String(s[key] as number)}
        onChange={(e) => set(key, num(e.target.value) as never)}
      />
    </Field>
  );

  return (
    <FormDialog
      open
      title="Sales rules"
      description={t("These apply to {project}; changes apply to new bookings.", {
        project: p.name,
      })}
      onClose={onClose}
      onSubmit={() => void submit()}
      busy={busy}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Zone">
          <Input value={zone} onChange={(e) => setZone(e.target.value)} />
        </Field>
        {numberField("Hold length (hours)", "holdHours")}
        {numberField(
          "Days to sign the agreement",
          "agreementDays",
          "After the booking; then flagged, never cancelled.",
        )}
        {numberField("Lead credit (days)", "leadCreditDays")}
        {numberField("Lead alert after (hours without contact)", "leadAlertHours")}
        {numberField(
          "Staff commission (% of price)",
          "staffCommissionPercent",
          "Used when no broker brought the buyer.",
        )}
      </div>
      <div className="flex items-center justify-between gap-3 rounded-xl border border-border p-3">
        <span className="text-sm">
          <T>{"Brokers may hold units"}</T>
        </span>
        <Switch checked={s.brokersMayHold} onCheckedChange={(v) => set("brokersMayHold", v)} />
      </div>
      <fieldset className="space-y-2 rounded-xl border border-border p-3">
        <legend className="px-1 text-sm font-medium">{t("Cancellation")}</legend>
        <Choice
          value={s.cancellation.deposit}
          onChange={(v) => set("cancellation", { ...s.cancellation, deposit: v as "refund" })}
          options={[
            ["refund", "Refund everything paid"],
            ["forfeit", "Keep the deposit"],
            ["fee", "Keep a fee (percent of the price)"],
          ]}
        />
        {s.cancellation.deposit === "fee" && (
          <Field label="Fee (% of the price)" hint="Never more than was paid.">
            <Input
              {...amountProps}
              value={String(s.cancellation.feePercent)}
              onChange={(e) =>
                set("cancellation", { ...s.cancellation, feePercent: num(e.target.value) })
              }
            />
          </Field>
        )}
      </fieldset>
      <fieldset className="space-y-2 rounded-xl border border-border p-3">
        <legend className="px-1 text-sm font-medium">{t("Commission steps")}</legend>
        <p className="text-xs text-muted-foreground">
          {t("Shares must add up to 100%. Now: {total}%", { total: stepTotal })}
        </p>
        {s.commissionSteps.map((step, i) => (
          <div key={i} className="grid grid-cols-[1fr_5rem_5rem_auto] items-end gap-2">
            <Choice
              value={step.trigger}
              ariaLabel="When"
              onChange={(v) =>
                set(
                  "commissionSteps",
                  s.commissionSteps.map((x, j) =>
                    j === i ? { ...x, trigger: v as "booking" } : x,
                  ),
                )
              }
              options={[
                ["booking", "At booking"],
                ["paid_percent", "When this % is paid"],
                ["sold", "When sold"],
              ]}
            />
            <Input
              aria-label={t("Paid %")}
              {...amountProps}
              disabled={step.trigger !== "paid_percent"}
              value={String(step.paidPercent)}
              onChange={(e) =>
                set(
                  "commissionSteps",
                  s.commissionSteps.map((x, j) =>
                    j === i ? { ...x, paidPercent: num(e.target.value) } : x,
                  ),
                )
              }
            />
            <Input
              aria-label={t("Share %")}
              {...amountProps}
              value={String(step.share)}
              onChange={(e) =>
                set(
                  "commissionSteps",
                  s.commissionSteps.map((x, j) =>
                    j === i ? { ...x, share: num(e.target.value) } : x,
                  ),
                )
              }
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={s.commissionSteps.length === 1}
              onClick={() =>
                set(
                  "commissionSteps",
                  s.commissionSteps.filter((_, j) => j !== i),
                )
              }
            >
              <T>{"Remove"}</T>
            </Button>
          </div>
        ))}
        {s.commissionSteps.length < 6 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              set("commissionSteps", [
                ...s.commissionSteps,
                { trigger: "paid_percent", paidPercent: 100, share: 0 },
              ])
            }
          >
            <T>{"Add a step"}</T>
          </Button>
        )}
      </fieldset>
      <fieldset className="space-y-2 rounded-xl border border-border p-3">
        <legend className="px-1 text-sm font-medium">{t("Late payment penalty")}</legend>
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm">
            <T>{"Charge a penalty on overdue instalments"}</T>
          </span>
          <Switch
            checked={s.latePenalty.enabled}
            onCheckedChange={(v) => set("latePenalty", { ...s.latePenalty, enabled: v })}
          />
        </div>
        {s.latePenalty.enabled && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Penalty (% of the overdue amount)">
              <Input
                {...amountProps}
                value={String(s.latePenalty.percent)}
                onChange={(e) =>
                  set("latePenalty", { ...s.latePenalty, percent: num(e.target.value) })
                }
              />
            </Field>
            <Field label="Grace days">
              <Input
                type="number"
                min={0}
                value={String(s.latePenalty.graceDays)}
                onChange={(e) =>
                  set("latePenalty", { ...s.latePenalty, graceDays: num(e.target.value) })
                }
              />
            </Field>
          </div>
        )}
      </fieldset>
      <fieldset className="grid gap-3 rounded-xl border border-border p-3 sm:grid-cols-3">
        <legend className="px-1 text-sm font-medium">{t("Defects after handover")}</legend>
        {numberField("Defects period (months)", "defectsMonths")}
        {numberField("Urgent fix (hours)", "urgentFixHours")}
        {numberField("Normal fix (days)", "normalFixDays")}
      </fieldset>
      <fieldset className="grid gap-3 rounded-xl border border-border p-3 sm:grid-cols-2">
        <legend className="px-1 text-sm font-medium">{t("Site visits: map pin")}</legend>
        <Field label="Latitude">
          <Input
            inputMode="decimal"
            value={pin.latitude}
            onChange={(e) => setPin({ ...pin, latitude: e.target.value })}
          />
        </Field>
        <Field label="Longitude">
          <Input
            inputMode="decimal"
            value={pin.longitude}
            onChange={(e) => setPin({ ...pin, longitude: e.target.value })}
          />
        </Field>
        <Field label="Directions" className="sm:col-span-2">
          <Textarea
            rows={2}
            value={pin.directions}
            onChange={(e) => setPin({ ...pin, directions: e.target.value })}
          />
        </Field>
      </fieldset>
      <fieldset className="grid gap-3 rounded-xl border border-border p-3 sm:grid-cols-2">
        <legend className="px-1 text-sm font-medium">
          {t("Service charge (shown to buyers)")}
        </legend>
        <Field label="Monthly amount">
          <Input
            {...amountProps}
            value={service.monthlyAmount}
            onChange={(e) => setService({ ...service, monthlyAmount: e.target.value })}
          />
        </Field>
        <Field label="Managed by">
          <Input
            value={service.managedBy}
            onChange={(e) => setService({ ...service, managedBy: e.target.value })}
          />
        </Field>
        <Field label="Contact phone">
          <Input
            type="tel"
            value={service.contactPhone}
            onChange={(e) => setService({ ...service, contactPhone: e.target.value })}
          />
        </Field>
        <Field label="Contact email">
          <Input
            type="email"
            value={service.contactEmail}
            onChange={(e) => setService({ ...service, contactEmail: e.target.value })}
          />
        </Field>
        <Field label="What it covers" className="sm:col-span-2">
          <Textarea
            rows={2}
            value={service.covers}
            onChange={(e) => setService({ ...service, covers: e.target.value })}
          />
        </Field>
      </fieldset>
    </FormDialog>
  );
}
