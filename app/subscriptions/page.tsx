"use client";
// Subscriptions: Apple and Google own the prices, RevenueCat owns revenue,
// and this panel only controls what PawCare offers. When RevenueCat isn’t
// connected, revenue stays "—" rather than becoming an invented number.
import Link from "next/link";
import { useMemo, useState } from "react";
import { invalidate, qk, useQuery } from "@/lib/cache";
import { useRange } from "@/lib/range";
import { isDemoMode, repo } from "@/lib/repository";
import type { OfferConfig, StoreProduct, Subscriber, Subscriptions } from "@/lib/types";
import {
  Card, Empty, Grid, Hbars, Kpis, Loading, Modal, Notice, Page, Pill, toast,
  ReasonButton, Table, Tabs, Toggle, fmtDate,
} from "@/components/ui";

type Tab = "overview" | "products" | "subscribers" | "grants" | "price";
type SubStatus = Subscriber["status"];

const STATUS_LABEL: Record<SubStatus, string> = {
  active: "Active",
  trial: "Trial",
  grace: "Grace period",
  billing_issue: "Billing issue",
  cancelled_paid: "Cancelled · paid until end",
  refunded: "Refunded",
  lifetime: "Lifetime",
};

function statusTone(status: SubStatus): string {
  if (status === "active") return "green";
  if (status === "billing_issue" || status === "refunded") return "red";
  if (status === "grace" || status === "trial") return "amber";
  if (status === "lifetime") return "pink";
  return "lilac"; // cancelled but still paid: access continues, so not a red state
}

const storeLabel = (store: string) =>
  store === "apple" ? "Apple" : store === "google" ? "Google" : "Comp";

/** syncedAt is a date once RevenueCat is live, and an honest sentence before that. */
const syncedLabel = (v: string) => (/^\d{4}-\d{2}-\d{2}/.test(v) ? fmtDate(v) : v);

const PRICE_CHECKLIST: { id: string; title: string; detail: string; href?: string; hrefLabel?: string }[] = [
  {
    id: "decide",
    title: "Decide the price per storefront first",
    detail: "PawCare launches in GB (£) and Ireland (€). Set both deliberately — don’t let a store auto-conversion pick the Irish price for you.",
  },
  {
    id: "apple-existing",
    title: "Apple: choose what happens to existing subscribers",
    detail: "In App Store Connect you schedule the new subscription price and choose whether existing subscribers keep their current price or move to the new one. Preserving the old price is the kind default for a care app.",
    href: "https://appstoreconnect.apple.com/",
    hrefLabel: "App Store Connect",
  },
  {
    id: "apple-consent",
    title: "Apple: allow time for notice and, where it applies, consent",
    detail: "Apple notifies subscribers ahead of an increase, and in some regions and cases the subscriber has to actively consent or the subscription simply doesn’t renew. Schedule weeks ahead and read Apple’s current rules before picking a date — a price rise can quietly churn people who never saw the prompt.",
  },
  {
    id: "google-existing",
    title: "Google: plan the legacy cohorts",
    detail: "Play Console price changes create pricing cohorts: existing subscribers can stay on their legacy price, or you can move them with an opt-in flow. Decide cohort by cohort, because “the price” stops being one number after the first change.",
    href: "https://play.google.com/console/",
    hrefLabel: "Google Play Console",
  },
  {
    id: "google-notice",
    title: "Google: check the notice window and opt-in deadline",
    detail: "Existing subscribers get advance notice and a deadline to accept an increase. People who don’t respond don’t keep paying the new price by default, so model the drop-off before you commit.",
  },
  {
    id: "promise",
    title: "Re-check the free promise before anything ships",
    detail: "Reminders stay free and records are never locked, whatever the Premium price becomes. If a price change only works by moving care behind the paywall, it isn’t a price change PawCare can make.",
  },
  {
    id: "comms",
    title: "Write the owner-facing explanation",
    detail: "Plain words, ahead of the store notification: what changes, when, who keeps their old price, and what stays free either way. Owners should hear it from PawCare first.",
  },
  {
    id: "sync",
    title: "After the stores confirm, verify the sync here",
    detail: "The new prices arrive through RevenueCat and show up read-only on the Store products tab. If this panel still shows the old price, the sync hasn’t landed — don’t announce anything until it has.",
    href: "https://app.revenuecat.com/",
    hrefLabel: "RevenueCat",
  },
];

export default function SubscriptionsPage() {
  const { range, label } = useRange();
  const [tab, setTab] = useState<Tab>("overview");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [storeFilter, setStoreFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [checked, setChecked] = useState<Record<string, boolean>>({});

  const { data, error: loadError } = useQuery(
    qk("subscriptions", { ...range }),
    () => repo().subscriptions(range),
  );

  const subscribers = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.subscribers.filter((s) =>
      (statusFilter === "all" || s.status === statusFilter) &&
      (storeFilter === "all" || s.store === storeFilter) &&
      (!q || s.name.toLowerCase().includes(q) || s.email.toLowerCase().includes(q)));
  }, [data, search, statusFilter, storeFilter]);

  if (!data) {
    return (
      <Page title="Subscriptions" sub="Premium, trials and what the stores charge for them.">
        <Loading error={loadError} />
      </Page>
    );
  }

  // Revenue is never estimated from subscriber counts. Until RevenueCat is
  // connected the KPI renders as "—", whatever else the payload carries.
  const kpis = data.kpis.map((k) =>
    k.format === "money" && !data.revenuecatConnected && !isDemoMode()
      ? { ...k, value: 0, previous: null, note: "RevenueCat owns revenue — not connected yet, so no number is invented here" }
      : k);

  const count = (status: SubStatus) => data.subscribers.filter((s) => s.status === status).length;
  const attention = data.subscribers.filter((s) => s.status === "billing_issue" || s.status === "grace");
  const trials = data.subscribers.filter((s) => s.status === "trial");
  const failedWebhooks = data.webhookEvents.filter((w) => w.status === "failed");
  const mix = (Object.keys(STATUS_LABEL) as SubStatus[])
    .map((status) => ({ label: STATUS_LABEL[status], value: count(status) }))
    .filter((row) => row.value > 0);
  const byStore = ["apple", "google", "comp"]
    .map((store) => ({ label: storeLabel(store), value: data.subscribers.filter((s) => s.store === store).length }))
    .filter((row) => row.value > 0);

  async function act(id: string, run: () => Promise<void>, done: string) {
    if (busy) return;
    setBusy(id); setError(""); setNotice("");
    try {
      await run();
      invalidate("subscriptions");
      setNotice(done);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const doneSteps = PRICE_CHECKLIST.filter((s) => checked[s.id]).length;

  return (
    <Page
      title="Subscriptions"
      sub={`Premium for ${label}. The stores set prices and RevenueCat reports revenue; this panel controls what’s offered and who gets a comp.`}
    >
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "overview", label: "Overview" },
          { key: "products", label: "Store products" },
          { key: "subscribers", label: "Subscribers" },
          { key: "grants", label: "Trials, promos & comps" },
          { key: "price", label: "Price changes" },
        ]}
      />

      {error && <Notice tone="red"><b>That didn’t go through.</b> {error}</Notice>}
      {notice && <Notice tone="teal">{notice}</Notice>}

      {tab === "overview" && (
        <>
          <Kpis items={kpis} />
          {!data.revenuecatConnected && (
            <Notice>
              <b>RevenueCat isn’t connected{isDemoMode() ? " — the revenue above is labelled sample demo data, and live mode shows “—”" : ", so revenue shows “—”"}.</b> Subscriber counts
              can’t stand in for money: trials, comps, grace periods, refunds and store fees
              all sit between the two. Once RevenueCat is wired up, revenue and the synced
              store prices appear here on their own.
            </Notice>
          )}
          <PlanCards offer={data.offer} />
          <Grid cols={2}>
            <Card title="Subscriber mix" accent="#8B7CF6">
              <p className="muted small" style={{ marginTop: 0 }}>
                Everyone who had started Premium by the end of this range, by where their
                entitlement stands now.
              </p>
              {mix.length ? <Hbars data={mix} /> : <Empty text="No subscribers yet in this range." />}
              {byStore.length > 0 && (
                <>
                  <h3>Where they subscribed</h3>
                  <Hbars data={byStore} />
                </>
              )}
            </Card>
            <Card title="Worth a look" accent="#EF7FA6">
              <div className="stat-list">
                <div><span>Billing issues</span><b>{count("billing_issue")}</b></div>
                <div><span>In grace period</span><b>{count("grace")}</b></div>
                <div><span>On trial</span><b>{trials.length}</b></div>
                <div><span>Cancelled, still paid</span><b>{count("cancelled_paid")}</b></div>
                <div><span>Failed webhooks</span><b>{failedWebhooks.length}</b></div>
                <div><span>Lifetime</span><b>{count("lifetime")}</b></div>
              </div>
              <p className="muted small">
                A billing issue or grace period usually means an expired card, not a lost
                owner — the store is already retrying. PawCare keeps reminders running
                throughout, so a pet’s dose never waits on a payment method.
              </p>
              <div className="row">
                <button className="btn small" onClick={() => { setStatusFilter("billing_issue"); setTab("subscribers"); }}>
                  See billing issues
                </button>
                <button className="btn small" onClick={() => setTab("grants")}>Trials &amp; comps</button>
                {failedWebhooks.length > 0 && (
                  <button className="btn small" onClick={() => setTab("price")}>Replay failed webhooks</button>
                )}
              </div>
            </Card>
          </Grid>
          {attention.length > 0 && (
            <Card title="Payments the stores are retrying" accent="#E8B33C">
              <SubscriberTable rows={attention} />
            </Card>
          )}
        </>
      )}

      {tab === "products" && (
        <>
          <Notice tone="lilac">
            <b>Apple and Google own these prices.</b> They’re set in App Store Connect and
            Play Console, synced through RevenueCat, and read-only here — the schema has no
            price write path at all. What this panel controls is the offering: which products
            the paywall shows. Turning a product off doesn’t touch anyone already subscribed
            to it.
          </Notice>
          <Card title="Store products & price sync" accent="#F07D1A">
            <SyncCheck />
            <Table head={["Store", "Product", "Store price (read-only)", "Period", "Synced", "Offered"]}>
              {data.products.map((p: StoreProduct) => (
                <tr key={p.id}>
                  <td><Pill tone={p.store === "apple" ? "lilac" : "teal"}>{storeLabel(p.store)}</Pill></td>
                  <td>
                    <b>{p.title}</b>
                    <div className="muted small"><code>{p.productId}</code></div>
                  </td>
                  <td>
                    <b>{p.priceDisplay}</b> <span className="muted" title="Set in the store console, never here">🔒</span>
                    <div className="muted small">{p.store === "apple" ? "App Store Connect" : "Play Console"}</div>
                  </td>
                  <td>{p.period}</td>
                  <td className="muted small">{syncedLabel(p.syncedAt)}</td>
                  <td>
                    <Toggle
                      on={p.offered}
                      label={busy === p.id ? "Saving…" : p.offered ? "On the paywall" : "Not offered"}
                      onChange={(offered) => void act(
                        p.id,
                        // p.id carries the store; productId alone is shared by Apple and Google.
                        () => repo().setProductOffered(p.id, offered),
                        `${p.title} (${storeLabel(p.store)}) is now ${offered ? "on the paywall" : "off the paywall"}. Existing subscribers aren’t affected.`,
                      )}
                    />
                  </td>
                </tr>
              ))}
            </Table>
            {!data.revenuecatConnected && (
              <p className="muted small">
                These prices are the planned launch prices, not a live sync — RevenueCat
                isn’t connected yet, so nothing here has been confirmed by a store.
              </p>
            )}
          </Card>
          <div style={{ height: 16 }} />
          <Card title="What stays free, always" accent="#3FA45B">
            <div className="stat-list">
              <div><span>Pets on the free plan</span><b>{data.rules.freePets}</b></div>
              <div><span>Dose &amp; vaccine reminders</span><b>{data.rules.remindersFree ? "Free" : "—"}</b></div>
              <div><span>Existing records</span><b>{data.rules.recordsNeverLocked ? "Never locked" : "—"}</b></div>
            </div>
            <p className="muted small" style={{ marginBottom: 0 }}>
              The free plan covers {data.rules.freePets} pets. Reminders are free on every
              plan, including after Premium lapses, and records an owner already entered are
              never locked behind a payment. The database refuses a config that breaks either
              promise — try it on Content &amp; Contact and you’ll see the refusal rather than
              a quiet success. Premium sells convenience, not care.
            </p>
          </Card>
        </>
      )}

      {tab === "products" && <><EntitlementsMatrix /><OfferConfigCard key={JSON.stringify(data.offer)} offer={data.offer} /></>}
      {tab === "subscribers" && (
        <Card title={`Subscribers (${subscribers.length} of ${data.subscribers.length})`} accent="#8B7CF6">
          <div className="filters">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or email"
              aria-label="Search subscribers"
            />
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Status">
              <option value="all">Every status</option>
              {(Object.keys(STATUS_LABEL) as SubStatus[]).map((s) => (
                <option key={s} value={s}>{STATUS_LABEL[s]}</option>
              ))}
            </select>
            <select value={storeFilter} onChange={(e) => setStoreFilter(e.target.value)} aria-label="Store">
              <option value="all">Every store</option>
              <option value="apple">Apple</option>
              <option value="google">Google</option>
              <option value="comp">Comp</option>
            </select>
            {(search || statusFilter !== "all" || storeFilter !== "all") && (
              <button className="btn small" onClick={() => { setSearch(""); setStatusFilter("all"); setStoreFilter("all"); }}>
                Clear filters
              </button>
            )}
          </div>
          <p className="muted small">
            “Cancelled · paid until end” still has Premium — the owner turned off renewal,
            not access. Grace and billing issue mean the store is retrying a payment while
            access continues.
          </p>
          {subscribers.length
            ? <SubscriberTable rows={subscribers} />
            : <Empty text="Nobody matches these filters." />}
        </Card>
      )}

      {tab === "grants" && (
        <>
          <Grid cols={2}>
            <Card title={`Trials running (${trials.length})`} accent="#E8B33C">
              {trials.length ? (
                <Table head={["Owner", "Plan", "Store", "Trial ends"]}>
                  {trials.map((s) => (
                    <tr key={s.userId}>
                      <td><Link href={`/users/${s.userId}`}>{s.name}</Link><div className="muted small">{s.country}</div></td>
                      <td>{s.plan}</td>
                      <td>{storeLabel(s.store)}</td>
                      <td>{fmtDate(s.renews)}</td>
                    </tr>
                  ))}
                </Table>
              ) : <Empty text="No trials running right now." />}
              <p className="muted small">
                Store trials convert or lapse in the store. PawCare doesn’t charge anyone
                itself, so there’s no “extend trial” button here — an apology or a pilot
                thank-you goes out as a grant instead.
              </p>
            </Card>
            <Card title="Promo codes" accent="#EF7FA6">
              <NewPromoButton />
              {data.promos.length ? (
                <Table head={["Code", "What it gives", "Used", "Expires", ""]}>
                  {data.promos.map((p) => (
                    <tr key={p.code}>
                      <td><code><b>{p.code}</b></code></td>
                      <td>{p.description}</td>
                      <td>{p.redemptions}</td>
                      <td>{fmtDate(p.expires)}</td>
                      <td><div className="row"><Pill tone={p.active ? "green" : "neutral"}>{p.active ? "Active" : "Paused"}</Pill>
                        <button className="btn small" onClick={async () => { await repo().setPromoActive(p.code, !p.active); invalidate("subscriptions"); invalidate("audit"); toast(p.active ? "Promo paused" : "Promo resumed", p.code); }}>{p.active ? "Pause" : "Resume"}</button></div></td>
                    </tr>
                  ))}
                </Table>
              ) : <Empty text="No promo codes yet." />}
            </Card>
          </Grid>
          <Card title="Comps and grants" accent="#1FA8A0">
            <p className="muted small" style={{ marginTop: 0 }}>
              Every grant carries a reason and an expiry, and revoking one needs a reason
              too — both land in the append-only audit log.
            </p>
            {data.grants.length ? (
              <Table head={["Owner", "Kind", "Reason", "Granted by", "Expires", ""]}>
                {data.grants.map((g) => (
                  <tr key={g.id}>
                    <td><b>{g.user}</b></td>
                    <td><Pill tone="teal">{g.kind.replaceAll("_", " ")}</Pill></td>
                    <td>{g.reason}</td>
                    <td>{g.grantedBy}</td>
                    <td>{fmtDate(g.expires)}</td>
                    <td>
                      {g.active ? (
                        <ReasonButton
                          label="Revoke"
                          danger
                          title={`Revoke ${g.user}'s ${g.kind.replaceAll("_", " ")}?`}
                          onConfirm={async (reason) => {
                            await repo().revokeGrant(g.id, reason);
                            invalidate("subscriptions");
                            setNotice(`Grant revoked for ${g.user}. Their reminders and records carry on as normal.`);
                          }}
                        />
                      ) : <Pill tone="neutral">Revoked</Pill>}
                    </td>
                  </tr>
                ))}
              </Table>
            ) : <Empty text="No comps or grants yet." />}
          </Card>
        </>
      )}

      {tab === "grants" && <><div style={{ height: 16 }} /><RefundsCard refunds={data.refunds} /></>}
      {tab === "price" && (
        <>
          <Notice tone="lilac">
            <b>This planner doesn’t change any price.</b> Prices only change in App Store
            Connect and Play Console, and the two stores run different rules for people who
            already subscribe. Work through both before picking a date — the checklist is
            just for this session and isn’t saved.
          </Notice>
          <Card title={`Price-change checklist · ${doneSteps} of ${PRICE_CHECKLIST.length} done`} accent="#F07D1A">
            <div className="track" style={{ marginBottom: 16 }}>
              <div style={{ width: `${(doneSteps / PRICE_CHECKLIST.length) * 100}%`, background: "#F07D1A" }} />
            </div>
            {PRICE_CHECKLIST.map((step) => (
              <div className="alert-row" key={step.id}>
                <input
                  type="checkbox"
                  checked={Boolean(checked[step.id])}
                  onChange={(e) => setChecked((c) => ({ ...c, [step.id]: e.target.checked }))}
                  aria-label={step.title}
                  style={{ width: 18, height: 18, flex: "none", marginTop: 2, accentColor: "#F07D1A" }}
                />
                <div>
                  <b style={checked[step.id] ? { textDecoration: "line-through", color: "var(--muted)" } : undefined}>
                    {step.title}
                  </b>
                  <div className="muted small">{step.detail}</div>
                  {step.href && (
                    <a className="btn small" style={{ display: "inline-block", marginTop: 8 }}
                      href={step.href} target="_blank" rel="noreferrer">
                      Open {step.hrefLabel} ↗
                    </a>
                  )}
                </div>
              </div>
            ))}
            {doneSteps === PRICE_CHECKLIST.length && (
              <Notice tone="teal">
                That’s the whole list. The last check is the Store products tab: the new
                prices should be sitting there, synced, before owners hear anything.
              </Notice>
            )}
          </Card>
          <div style={{ height: 16 }} />
          <Card title="RevenueCat webhook events" accent="#1FA8A0">
            <p className="muted small" style={{ marginTop: 0 }}>
              Duplicates are normal — the handler is idempotent and recognising one is it
              working, not failing. Only failed events need a replay.
            </p>
            {data.webhookEvents.length ? (
              <Table head={["Event", "Received", "Status", ""]}>
                {data.webhookEvents.map((w) => (
                  <tr key={w.id}>
                    <td><code>{w.type}</code><div className="muted small">{w.id}</div></td>
                    <td>{fmtDate(w.at)}</td>
                    <td>
                      <Pill tone={w.status === "processed" ? "green" : w.status === "failed" ? "red" : w.status === "queued" ? "amber" : "neutral"}>
                        {w.status}
                      </Pill>
                    </td>
                    <td>
                      {w.status === "failed" && (
                        <button
                          className="btn small primary"
                          disabled={busy === w.id}
                          onClick={() => void act(
                            w.id,
                            () => repo().replayWebhook(w.id),
                            `${w.type} is queued for replay. The entitlement updates once the handler processes it.`,
                          )}
                        >
                          {busy === w.id ? "Queueing…" : "Replay event"}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
            ) : (
              <Empty text="No webhook events yet. They’ll appear here once RevenueCat is connected and the first purchase lands." />
            )}
          </Card>
        </>
      )}
    </Page>
  );
}

function SubscriberTable({ rows }: { rows: Subscriber[] }) {
  return (
    <Table head={["Owner", "Country", "Plan", "Store", "Status", "Started", "Renews / paid until"]}>
      {rows.map((s) => (
        <tr key={s.userId}>
          <td>
            <Link href={`/users/${s.userId}`}>{s.name}</Link>
            <div className="muted small">{s.email}</div>
          </td>
          <td>{s.country}</td>
          <td>{s.plan}</td>
          <td>{storeLabel(s.store)}</td>
          <td><Pill tone={statusTone(s.status)}>{STATUS_LABEL[s.status]}</Pill></td>
          <td>{fmtDate(s.started)}</td>
          <td>{s.status === "lifetime" ? <span className="muted">No renewal</span> : fmtDate(s.renews)}</td>
        </tr>
      ))}
    </Table>
  );
}

const PLANS = [
  { name: "Free", price: "£0", ie: "€0 in Ireland", tag: "The care basics, forever", features: ["2 pets", "Dose & vaccine reminders — always free", "Medical records & documents", "QR lost-pet tag", "Records never locked"] },
  { name: "Premium", price: "£4.99/mo or £29.99/yr", ie: "€4.99 / €29.99 in Ireland", tag: "For the whole household", featured: true, features: ["Unlimited pets", "Shared household & family roles", "Travel countdown & AHC windows", "Sitter handover links", "A4 vet summary PDF", "Everything in Free"] },
  { name: "Lifetime", price: "£79.99", ie: "€79.99 in Ireland", tag: "Pay once, done", features: ["Everything in Premium", "One payment, no renewal", "Future Premium features included", "Records never locked, obviously"] },
];
function PlanCards({ offer }: { offer: OfferConfig }) {
  return <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))" }}>
    {PLANS.filter((x) => x.name !== "Lifetime" || offer.showLifetime).map((x) => (
      <div className={`plan-card${x.featured ? " featured" : ""}`} key={x.name}>
        <div className="row" style={{ justifyContent: "space-between" }}><b style={{ fontFamily: "Nunito", fontSize: 17 }}>{x.name}</b>
          {x.featured && offer.annualBestValue && <Pill tone="orange">Annual · best value</Pill>}</div>
        <div style={{ fontFamily: "Nunito", fontWeight: 900, fontSize: 21, marginTop: 8 }}>{x.price}</div>
        <div className="muted small">{x.ie} · {x.tag}{x.name === "Premium" ? ` · ${offer.trialDays}-day trial` : ""}</div>
        <ul>{x.features.map((f) => <li key={f}><span style={{ color: "var(--green)", fontWeight: 900 }}>✓</span> {f}</li>)}</ul>
      </div>))}
  </div>;
}

const ENTITLEMENTS: [string, string, string, string][] = [
  ["Pets", "2", "Unlimited", "Unlimited"], ["Dose & vaccine reminders", "✓", "✓", "✓"],
  ["Medical records & documents", "✓", "✓", "✓"], ["Existing records if you stop paying", "Never locked", "Never locked", "Never locked"],
  ["Household sharing", "—", "✓", "✓"], ["Travel countdown", "—", "✓", "✓"],
  ["Sitter handover", "—", "✓", "✓"], ["QR lost-pet tag", "✓", "✓", "✓"],
  ["A4 vet summary PDF", "—", "✓", "✓"], ["Photo memories", "Limited", "Unlimited", "Unlimited"],
  ["Symptom guides (vet-reviewed)", "✓", "✓", "✓"],
];
function EntitlementsMatrix() {
  return <><div style={{ height: 16 }} /><Card title="Entitlements matrix" accent="#8B7CF6">
    <p className="muted small" style={{ marginTop: 0 }}>Eleven rows, one promise running through them: care isn&apos;t the paywall. Reminders, records and QR stay free because a pet shouldn&apos;t miss a dose over a subscription.</p>
    <Table head={["Feature", "Free", "Premium", "Lifetime"]}>
      {ENTITLEMENTS.map(([f, a, b, c]) => <tr key={f}><td><b>{f}</b></td>
        {[a, b, c].map((v, i) => <td key={i}>{v === "✓" ? <span style={{ color: "var(--green)", fontWeight: 900 }}>✓</span> : v === "—" ? <span className="muted">—</span> : v}</td>)}</tr>)}
    </Table>
  </Card></>;
}

function OfferConfigCard({ offer }: { offer: OfferConfig }) {
  const [cfg, setCfg] = useState(offer); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const set = (patch: Partial<OfferConfig>) => setCfg((c) => ({ ...c, ...patch }));
  return <><div style={{ height: 16 }} /><Card title="Offer configuration" accent="#EF7FA6">
    <p className="muted small" style={{ marginTop: 0 }}>What the paywall offers and says. Prices themselves live in the stores; this is trial length, limits and words — and every save is audited with before and after.</p>
    <Grid cols={2}>
      <div className="field"><label>Trial days</label><input type="number" min={0} max={90} value={cfg.trialDays} onChange={(e) => set({ trialDays: Number(e.target.value) })} /></div>
      <div className="field"><label>Free pet limit</label><input type="number" min={1} max={10} value={cfg.freePetLimit} onChange={(e) => set({ freePetLimit: Number(e.target.value) })} /></div>
    </Grid>
    <div className="field"><label>Paywall headline</label><input value={cfg.paywallHeadline} onChange={(e) => set({ paywallHeadline: e.target.value })} /></div>
    <div className="field"><label>Paywall sub-copy</label><textarea rows={2} value={cfg.paywallSub} onChange={(e) => set({ paywallSub: e.target.value })} /></div>
    <div className="row" style={{ gap: 22, margin: "10px 0 16px" }}>
      <Toggle on={cfg.showLifetime} onChange={(v) => set({ showLifetime: v })} label="Show Lifetime on the paywall" />
      <Toggle on={cfg.annualBestValue} onChange={(v) => set({ annualBestValue: v })} label="Mark annual as best value" />
    </div>
    {err && <p className="err">{err}</p>}
    <button className="btn primary" disabled={busy} onClick={async () => {
      setBusy(true); setErr("");
      try { await repo().saveOfferConfig(cfg); invalidate("subscriptions"); invalidate("audit"); toast("Offer saved", "The paywall picks this up on next launch. Audited, before and after."); }
      catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
    }}>{busy ? "Saving…" : "Save offer configuration"}</button>
  </Card></>;
}

function SyncCheck() {
  const [result, setResult] = useState(""); const [busy, setBusy] = useState(false);
  return <div style={{ marginBottom: 14 }}>
    <button className="btn small" disabled={busy} onClick={async () => { setBusy(true); try { setResult(await repo().checkPriceSync()); } finally { setBusy(false); } }}>
      {busy ? "Checking…" : "Check sync"}</button>
    {result && <Notice tone="amber">{result}</Notice>}
  </div>;
}

function NewPromoButton() {
  const [open, setOpen] = useState(false); const [code, setCode] = useState(""); const [desc, setDesc] = useState("");
  const [expires, setExpires] = useState(""); const [err, setErr] = useState("");
  return <div style={{ marginBottom: 12 }}>
    <button className="btn small primary" onClick={() => setOpen(true)}>New promo</button>
    {open && <Modal title="New promo code" onClose={() => setOpen(false)}>
      <div className="field"><label>Code</label><input autoFocus value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="SHELTER2027" /></div>
      <div className="field"><label>What it gives</label><textarea rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="3 months Premium for adopted pets" /></div>
      <div className="field"><label>Expires</label><input type="date" value={expires} onChange={(e) => setExpires(e.target.value)} /></div>
      {err && <p className="err">{err}</p>}
      <div className="row">
        <button className="btn primary" disabled={code.trim().length < 3 || !desc.trim() || !expires} onClick={async () => {
          try { await repo().createPromo(code.trim(), desc.trim(), expires); invalidate("subscriptions"); invalidate("audit"); toast("Promo created", `${code} is active until ${expires}.`); setOpen(false); }
          catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
        }}>Create promo</button>
        <button className="btn" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </Modal>}
  </div>;
}

function RefundsCard({ refunds }: { refunds: Subscriptions["refunds"] }) {
  return <Card title="Refund requests" accent="#D64545">
    <Notice tone="teal"><b>Records are never deleted, whatever happens to the money.</b> Approving a refund ends Premium; the pets, medical history and photos stay, and reminders keep running on the free plan.</Notice>
    {refunds.length === 0 ? <Empty text="No refund requests. They'll arrive through RevenueCat and the stores once those are connected." /> : (
      <Table head={["Owner", "Plan", "Amount", "Store", "Why", "Asked", "Status", ""]}>
        {refunds.map((r) => <tr key={r.id}>
          <td>{r.userId ? <Link href={`/users/${r.userId}`}>{r.user}</Link> : <b>{r.user}</b>}</td>
          <td>{r.plan}</td><td><b>{r.amount}</b></td><td>{r.store}</td><td className="small">{r.reason}</td><td>{fmtDate(r.at)}</td>
          <td><Pill tone={r.status === "pending" ? "amber" : r.status === "approved" ? "green" : "neutral"}>{r.status}</Pill></td>
          <td>{r.status === "pending" && <div className="row">
            <button className="btn small primary" onClick={async () => { await repo().updateRefund(r.id, "approved"); invalidate("subscriptions"); invalidate("audit"); toast("Refund approved", "Premium ends; every record stays."); }}>Approve</button>
            <button className="btn small" onClick={async () => { await repo().updateRefund(r.id, "declined"); invalidate("subscriptions"); invalidate("audit"); toast("Refund declined", "The owner gets a plain-English reason, not silence."); }}>Decline</button>
          </div>}</td>
        </tr>)}
      </Table>)}
  </Card>;
}
