"use client";
// Payments: what PawCare owns (the offering, where Premium is pitched, comp
// grants) beside what the stores own (every price, every refund, revenue).
// Money never mixes currencies here, a target never dresses as a price, and
// a control with nothing real behind it explains itself instead of saving.
import { useState } from "react";
import Link from "next/link";
import { invalidate, qk, useQuery } from "@/lib/cache";
import { countryLabel, fmtMoney, type PaymentsData } from "@/lib/global";
import { globalRepo } from "@/lib/global-repo";
import { useRange } from "@/lib/range";
import { TierPill, useRegistry } from "@/components/global-ui";
import {
  Card, Empty, Grid, Loading, Notice, Page, Pill, Table, Tabs, Toggle, fmtDate, toast,
} from "@/components/ui";

type Tab = "offering" | "countries" | "money" | "audit";

export default function PaymentsPage() {
  const [tab, setTab] = useState<Tab>("offering");
  const { range } = useRange();
  const { data, error } = useQuery(qk("global-payments", { ...range }), () => globalRepo().payments(range));
  const { data: registry } = useRegistry();
  if (!data) return <Page title="Payments" sub="The stores own the prices. This screen owns the offering.">
    <Loading error={error} /></Page>;
  return (
    <Page title="Payments"
      sub="One Premium entitlement per person, three doors into it — store subscriptions, admin grants, lifetime — and records behind none of them. Apple and Google set every price per storefront; this panel decides what’s offered and where.">
      {data.notes.map((n) => <Notice key={n} tone={/sandbox/i.test(n) && /grants real/i.test(n) ? "red" : "amber"}>{n}</Notice>)}
      <Tabs value={tab} onChange={setTab} tabs={[
        { key: "offering", label: "Offering & store products" },
        { key: "countries", label: "Premium by country" },
        { key: "money", label: "Money & reconciliation" },
        { key: "audit", label: "Webhook audit" },
      ]} />
      {tab === "offering" && <Offering data={data} />}
      {tab === "countries" && (registry ? <ByCountry data={data} countries={registry.countries}
        flagsWritable={registry.paymentsFlagsWritable} /> : <Loading />)}
      {tab === "money" && <Money data={data} />}
      {tab === "audit" && <Audit data={data} />}
    </Page>
  );
}

function Offering({ data }: { data: PaymentsData }) {
  const [products, setProducts] = useState(data.offering.products.map((p) =>
    ({ productId: p.productId, offered: p.offered, highlighted: p.highlighted })));
  const [leadTrial, setLeadTrial] = useState(data.offering.leadWithTrial);
  const [err, setErr] = useState("");
  const set = (id: string, patch: Partial<typeof products[0]>) =>
    setProducts((xs) => xs.map((x) => x.productId === id ? { ...x, ...patch }
      : patch.highlighted ? { ...x, highlighted: false } : x));
  return <>
    <Notice tone="teal"><b>The app never formats a price it computed.</b> The paywall renders
      RevenueCat’s localised <span className="mono">priceString</span> verbatim, trial copy only
      when the store says this account is eligible, and no purchase UI at all where Premium
      isn’t sellable. The full contract for the Flutter screen is in
      docs/global-admin-payments-contract.md.</Notice>
    {!data.offering.writable && <Notice tone="amber">
      <b>There’s no offering table in the schema yet,</b> so order and highlighting can’t save
      anywhere real — the switches below are disabled rather than decorative. Until the table
      lands, product order lives in RevenueCat’s offering, and per-country pitch lives on the
      registry once its columns exist.</Notice>}
    <Grid cols={3}>
      {data.offering.products.map((p) => {
        const mine = products.find((x) => x.productId === p.productId)!;
        return <Card key={p.productId} title={p.label}>
          <p className="mono small">{p.productId}</p>
          <p className="muted small">{p.targetNote}</p>
          {p.synced.length === 0
            ? <Empty text={data.offering.revenuecatConnected
                ? "Not synced from either store yet. Create it in both stores with this exact id — ids are immutable, which is why they’re locked in the contract first."
                : "RevenueCat isn’t connected, so no store price exists to show. The target above is a target."} />
            : <Table head={["Storefront", "Store price", "Trial", "Offered"]}>
                {p.synced.map((s) => <tr key={`${s.store}-${s.storefront}`}>
                  <td className="small">{s.store === "app_store" ? "Apple" : "Google"} · {s.storefront}
                    <br /><span className="muted small">synced {fmtDate(s.syncedAt)}</span></td>
                  <td><b>{fmtMoney(s.amount, s.currency)}</b></td>
                  <td className="small">{s.trialDays ? `${s.trialDays} days (store offer)` : "—"}</td>
                  <td><Toggle on={s.offered} onChange={async (v) => {
                    setErr("");
                    try {
                      await globalRepo().setProductOffered(s.store, p.productId, s.storefront, v);
                      invalidate("global-payments");
                      toast("Storefront updated", `Only ${s.storefront} changed. The audit log has the store, product and storefront.`);
                    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
                  }} /></td>
                </tr>)}
              </Table>}
          <div className="row" style={{ marginTop: 10 }}>
            <Toggle on={mine.offered} onChange={(v) => data.offering.writable && set(p.productId, { offered: v })} label="Offered" />
            <Toggle on={mine.highlighted} onChange={(v) => data.offering.writable && set(p.productId, { highlighted: v })} label="Highlighted" />
          </div>
        </Card>;
      })}
    </Grid>
    <Card title="How the paywall leads">
      <div className="row" style={{ gap: 20 }}>
        <Toggle on={leadTrial} onChange={(v) => data.offering.writable && setLeadTrial(v)} label="Lead with the trial when the store says they’re eligible" />
      </div>
      <p className="muted small">Trial length is a store introductory offer, so there’s no box for
        it here — the synced length shows beside each storefront above. Promo codes are the same
        story: Apple offer codes and Play promo codes are created in the stores, and there’s
        deliberately no PawCare code table, because nothing in the app can redeem one. Comp
        Premium for a person already works from their user screen, and a grant never edits a
        store row, so an Apple refund can’t eat a support comp.</p>
      {err && <Notice tone="red">{err}</Notice>}
      {data.offering.writable && <button className="btn primary" onClick={async () => {
        setErr("");
        try { await globalRepo().saveOffering({ products, leadWithTrial: leadTrial }, "Offering edit");
          toast("Offering saved", "Prices didn’t move — they never do from here."); }
        catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
      }}>Save offering</button>}
    </Card>
  </>;
}

function ByCountry({ data, countries, flagsWritable }: {
  data: PaymentsData; countries: import("@/lib/global").Country[]; flagsWritable: boolean;
}) {
  const relevant = countries.filter((c) => c.storeAvailable || c.holdReason || c.tier !== "universal"
    || data.subscribersByCountry.some((s) => s.country === c.code));
  return <>
    <Notice tone="teal"><b>Gate the pitch, and possibly the price, by country.</b> At £4.99
      PawCare sits above the records norm, which is defensible only where the pack and travel
      prep exist. Full pitch names travel countdowns and booklet names; soft sells the
      household and the record and mustn’t imply verified local guidance; hidden leaves Premium
      in Settings with nothing pitching it. Where Premium isn’t sellable, the app shows no buy
      button and no price in someone else’s currency.</Notice>
    {!flagsWritable && <Notice tone="amber">Pitch and sellable derive from tier and store
      availability until the backend adds the columns, so this table is read-only live. Edit
      tier and store availability on <Link href="/countries">Countries</Link>.</Notice>}
    <Card>
      <Table head={["Country", "Tier", "Store", "Pitch", "Premium", "Subscribers (production)", "Sandbox rows"]}>
        {relevant.map((c) => {
          const subs = data.subscribersByCountry.filter((s) => s.country === c.code);
          return <tr key={c.code}>
            <td><b>{countryLabel(c.code)}</b>{c.holdReason && <><br /><span className="small">⛔ {c.holdReason}</span></>}</td>
            <td><TierPill tier={c.tier} /></td>
            <td>{c.storeAvailable ? <Pill tone="green">Available</Pill> : <span className="muted small">Not listed</span>}</td>
            <td><Pill tone={c.pitch === "full" ? "green" : c.pitch === "soft" ? "amber" : "neutral"}>{c.pitch}</Pill></td>
            <td className="small">{c.sellable ? "On sale" : "Not on sale"}</td>
            <td className="small">{subs.length
              ? subs.map((s) => `${s.count} · ${s.store === "app_store" ? "Apple" : "Google"} ${s.currency}`).join("  |  ")
              : <span className="muted">none</span>}</td>
            <td>{subs.reduce((n, s) => n + s.sandbox, 0) || "—"}</td>
          </tr>;
        })}
      </Table>
      <p className="muted small">Subscriber country is the profile’s country today. RevenueCat
        also sends the storefront country, and the two will legitimately differ — mostly expats.
        Capturing it is in the webhook audit, because “someone bought from a held territory”
        can’t be flagged without it.</p>
    </Card>
  </>;
}

function Money({ data }: { data: PaymentsData }) {
  return <>
    <Grid cols={2}>
      <Card title="Money, per currency">
        {data.money.length === 0
          ? <Empty text="No store rows yet. Before products exist there can’t be any, and an invented £0.00 total would be worse than saying so." />
          : <Table head={["Currency", "Production subscribers", "Refunds (range)", "Refunded", "Sandbox"]}>
              {data.money.map((m) => <tr key={m.currency}>
                <td><b>{m.currency}</b></td><td>{m.subscribers}</td><td>{m.refunds}</td>
                <td>{m.refunds ? fmtMoney(m.refundedAmount, m.currency === "—" ? null : m.currency) : "—"}</td>
                <td>{m.sandboxRows || "—"}</td>
              </tr>)}
            </Table>}
        <p className="muted small">There’s no total row, on purpose. A total would need an
          exchange rate and a date, and then it would be an opinion wearing a number’s clothes.
          RevenueCat’s charts own revenue, MRR and churn; the stores own payouts.</p>
      </Card>
      <Card title="Reconciliation">
        {data.flags.length === 0
          ? <Empty text="Nothing flagged. The view watches for refunds without a revoke, access after a latest-period refund, family leaks, overdue requests and chargebacks without a case." />
          : data.flags.map((f, i) => <div className="alert-row" key={i}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="row"><Pill tone={f.severity === "high" ? "red" : f.severity === "medium" ? "amber" : "neutral"}>{f.severity}</Pill>
                  <b className="mono small">{f.flag}</b>
                  <span className="muted small">{[f.country, f.currency, f.at && fmtDate(f.at)].filter(Boolean).join(" · ")}</span></div>
                <p className="small" style={{ margin: "4px 0 0" }}>{f.detail}</p>
              </div>
            </div>)}
        <p className="muted small">Since 0016 the view also flags the global cases: sandbox rows,
          a purchase from a held territory, storefront/profile mismatch, and a currency the
          registry doesn’t expect. This screen renders whatever the view returns, so new flags
          appear without a panel change. Refund cases themselves live in
          {" "}<Link href="/subscriptions">Subscriptions</Link>.</p>
      </Card>
    </Grid>
  </>;
}

function Audit({ data }: { data: PaymentsData }) {
  const findings: [string, string, string][] = [
    ["green", "0016 closed the audit’s gaps",
      "Sandbox grants nothing now — has_premium() wants production said out loud, and a null environment doesn’t grant either. The storefront territory, offer code, tax and commission land as columns, an unrecognised entitlement stores its event and skips the subscription row, TRANSFER moves the store rows so the old account loses Premium, and money holds three decimals so KWD and BHD don’t round."],
    ["amber", "Lifetime in odd statuses is still undecided",
      "A lifetime row grants Premium in expired and paused; only refunded and transferred stop it. Probably harmless, but 0016 deliberately didn’t decide it quietly — “lifetime and not refunded” should be a choice, not an accident."],
    ["amber", "Play prepaid plans would read as lifetime",
      "Don’t create prepaid base plans without teaching the webhook first. SUBSCRIPTION_EXTENDED and TEMPORARY_ENTITLEMENT_GRANT also stay stored and ignored, on purpose and by name."],
    ["neutral", "Revenue has no ledger, honestly",
      "subscriptions.price_amount is overwritten by every event and a trial writes 0, so the stats RPC rightly refuses to sum it. RevenueCat owns revenue until a revenue_events table exists; 0016’s columns are what that table will need, not a substitute."],
    ["neutral", "Offering order still lives in RevenueCat",
      "The offering table was the one backend ask 0016 didn’t take. Product order, highlighting and lead-with-trial have nowhere real to save live, so the switches above explain instead of pretending."],
    ["green", "What already travels well",
      "Money moves as price_in_purchased_currency with its currency, never the USD figure mislabelled. Refunds record idempotently, unknowns stay unknown, and a chargeback becomes a case for a person rather than an automatic suspension."],
  ];
  return <>
    <div className="stat-list" style={{ marginBottom: 16 }}>
      <div><span>Webhooks processed (range)</span><b>{data.webhook.processed}</b></div>
      <div><span>Failed — replay in Operations</span><b>{data.webhook.failed}</b></div>
      <div><span>Ignored (stored, not guessed at)</span><b>{data.webhook.ignored}</b></div>
      <div><span>Last delivery</span><b>{data.webhook.lastAt ? fmtDate(data.webhook.lastAt) : "never"}</b></div>
    </div>
    <Card title="The webhook, read through a global lens">
      <p className="muted small">Full detail, with the backend asks as one list, is in
        docs/global-admin-payments-contract.md, and 0016’s header says what it deliberately
        didn’t decide. Nothing on this tab is a button, because none of these belongs in a
        browser.</p>
      {findings.map(([tone, title, body]) => <div className="alert-row" key={title}>
        <Pill tone={tone}>{tone === "red" ? "fix first" : tone === "green" ? "good" : tone === "amber" ? "gap" : "note"}</Pill>
        <div style={{ flex: 1, minWidth: 0 }}><b>{title}</b>
          <p className="small" style={{ margin: "3px 0 0" }}>{body}</p></div>
      </div>)}
    </Card>
  </>;
}
