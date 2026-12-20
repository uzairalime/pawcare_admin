"use client";
import Link from "next/link";
import { useState } from "react";
import { Card, Donut, Empty, Funnel, Grid, Kpis, LineBars, Loading, Page, Pill, Tabs } from "@/components/ui";
import { qk, useQuery } from "@/lib/cache";
import { useRange } from "@/lib/range";
import { repo } from "@/lib/repository";
import { countryLabel, fmtMoney } from "@/lib/global";

const SEV_COLOR = { high: "#D64545", medium: "#D9930D", low: "#1FA8A0" } as const;

export default function OverviewPage() {
  const { range, label } = useRange();
  const { data, loading, error } = useQuery(qk("overview", { ...range }), () => repo().overview(range));
  const [gran, setGran] = useState<"daily" | "weekly" | "monthly">("daily");
  const h = data?.headline;
  return (
    <Page title="Overview"
      sub={`How PawCare is doing for ${label}. Everything here except the current-state card recomputes with the date range at the top, and every stats module reads that same range.`}>
      {loading || !data || !h ? <Loading error={error} /> : <>
        <div className="kpis">
          <div className="kpi"><span className="kpi-label">Registered users</span><strong>{h.registered.toLocaleString()}</strong>
            <span className="delta up">+{h.registeredNew} new in this range</span><span className="kpi-note">Cumulative, all time</span></div>
          <div className="kpi"><span className="kpi-label">Active pets</span><strong>{h.pets.toLocaleString()}</strong>
            <span className="kpi-note">🐶 {h.dogs} dogs · 🐱 {h.cats} cats</span></div>
          <div className="kpi"><span className="kpi-label">Premium subscribers</span><strong>{h.premium.toLocaleString()}</strong>
            <span className="delta up">+{h.premiumNew} in this range</span><span className="kpi-note">{h.premiumPct}% of registered users</span></div>
          <div className="kpi"><span className="kpi-label">Revenue in range</span>
            <strong>{!h.revenue?.length ? "—" : h.revenue.map((r) => fmtMoney(Math.round(r.amount), r.currency)).join(" + ")}</strong>
            <span className="kpi-note">{h.revenueNote}</span></div>
        </div>
        <Kpis items={data.kpis} />

        <Card title="Right now" accent="#1FA8A0">
          <p className="muted small" style={{ margin: "-6px 0 14px" }}>Current state, as of this moment. This card is never date-filtered — “open tickets last month” isn’t a thing you can act on.</p>
          <div className="stat-list">{data.currentState.map((s) => <div key={s.label}><span>{s.label}</span><b>{s.value}</b></div>)}</div>
        </Card>
        <div style={{ height: 16 }} />

        <Grid cols={2}>
          <Card title="Active users" accent="#F07D1A">
            <Tabs value={gran} onChange={setGran} tabs={[{ key: "daily", label: "Daily" }, { key: "weekly", label: "Weekly" }, { key: "monthly", label: "Monthly" }]} />
            <p className="muted small" style={{ margin: "0 0 10px" }}>Owners who actually did something for a pet, with new signups as bars behind the line. The toggle re-buckets the same range — it doesn’t refetch.</p>
            <LineBars data={data.activeBy[gran].length ? data.activeBy[gran] : data.activeBy.daily} />
          </Card>
          <Card title="Needs attention" accent="#D64545">
            {data.alerts.length === 0
              ? <Empty text="Nothing needs attention right now. Support, privacy deadlines and failed jobs all look quiet." />
              : data.alerts.map((a) => (
                <div className="alert-row" key={a.id}>
                  <span className="sev" style={{ background: SEV_COLOR[a.severity] }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="row" style={{ gap: 8 }}><b>{a.title}</b>
                      <Pill tone={a.severity === "high" ? "red" : a.severity === "medium" ? "amber" : "teal"}>{a.severity}</Pill></div>
                    <p className="muted small" style={{ margin: "3px 0 0" }}>{a.detail}</p>
                  </div>
                  <Link className="btn small" href={a.href}>Open</Link>
                </div>))}
          </Card>
        </Grid>

        <Grid cols={2}>
          <Card title="Activation, for people who signed up in this range" accent="#EF7FA6">
            <Funnel steps={data.funnel} />
            <p className="muted small" style={{ marginBottom: 0 }}>Each percentage is of the previous step, so you can see exactly where people stop. Hatched steps come from PostHog EU, which isn’t connected yet. The full picture is in <Link href="/analytics" style={{ fontWeight: 700, color: "#B85E08" }}>Analytics</Link>.</p>
          </Card>
          <Card title="Where users are" accent="#0f766e">
            <Donut data={data.countries.map((c) => ({ ...c, label: /^[A-Z]{2}$/.test(c.label) ? countryLabel(c.label) : c.label }))} />
            <p className="muted small" style={{ marginBottom: 0, marginTop: 14 }}>
              Waitlist: <b style={{ color: "var(--ink)" }}>{data.waitlist.total} people</b>{data.waitlist.byCountry.length ? " — " + data.waitlist.byCountry.map((c) => `${c.value} in ${c.label}`).join(", ") : ""}.
              Every country stays named rather than folded into “elsewhere”, because this list is how the next pack gets chosen.
            </p>
          </Card>
        </Grid>
      </>}
    </Page>
  );
}
