"use client";
import { useMemo, useState } from "react";
import { Card, Empty, Funnel, Grid, Hbars, Loading, Notice, Page, Pill, Table, Tabs, fmtDate } from "@/components/ui";
import { qk, useQuery } from "@/lib/cache";
import { useRange } from "@/lib/range";
import { repo } from "@/lib/repository";
import { countryLabel } from "@/lib/global";
import { VaccineAnalyticsCard } from "@/components/vaccine-analytics";

function heatStyle(v: number): React.CSSProperties {
  const a = Math.min(1, Math.max(0.06, v / 100));
  return { background: `rgba(240,125,26,${a.toFixed(2)})`, color: a > 0.55 ? "#fff" : "var(--ink)" };
}
type Tab = "events" | "features" | "vaccines" | "funnel" | "retention";

export default function AnalyticsPage() {
  const { range, label } = useRange();
  const { data, loading, error } = useQuery(qk("analytics", { ...range }), () => repo().analytics(range));
  const [tab, setTab] = useState<Tab>("events");
  const [type, setType] = useState("all");
  const weeks = data ? Math.max(0, ...data.retention.map((r) => r.weeks.length)) : 0;
  const types = useMemo(() => [...new Set((data?.events ?? []).map((e) => e.type))].sort(), [data]);
  const events = (data?.events ?? []).filter((e) => type === "all" || e.type === type);

  return (
    <Page title="Analytics"
      sub={`Activation, care habits and retention for ${label}. Postgres is the operational truth — counts of things that really happened — and anything needing behavioural tracking is labelled as missing rather than estimated.`}>
      {loading || !data ? <Loading error={error} /> : <>
        <Notice tone="lilac">
          <b>Build vs buy: buy.</b> Behaviour analytics belongs to <b>PostHog EU</b> (consent-gated, no medical text, no session replay), not to a home-grown event pipeline we’d have to secure and maintain forever.
          {!data.posthogConnected && <> It <b>isn’t connected yet</b>, so the stream below is demo data shaped exactly like the real one, hatched funnel steps stay gaps, and nothing is back-filled to look finished.</>}
        </Notice>
        <Tabs value={tab} onChange={setTab} tabs={[
          { key: "events", label: "Event stream" }, { key: "features", label: "Feature usage" },
          { key: "vaccines", label: "Vaccine dates" },
          { key: "funnel", label: "Funnel" }, { key: "retention", label: "Retention cohorts" }]} />

        {tab === "vaccines" && <VaccineAnalyticsCard />}

        {tab === "events" && <>
          <Card title={`Event stream (${events.length} in this range)`} accent="#F07D1A">
            <p className="muted small" style={{ marginTop: 0 }}>Consent-aware by construction: only owners who granted analytics consent appear here at all, and events carry counts and categories — never medication names, conditions, doctor names or free text.</p>
            <div className="filters">
              <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Event type">
                <option value="all">Every type</option>
                {types.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              <Pill tone="green">Consent granted only</Pill>
              {!data.posthogConnected && <Pill tone="amber">PostHog EU not connected — demo stream</Pill>}
            </div>
            {events.length === 0 ? <Empty text={data.posthogConnected ? "No events in this range." : "PostHog EU isn't connected, so there's no live event stream yet."} /> : (
              <Table head={["Time", "Event", "User", "Detail", "Platform"]}>
                {events.slice(0, 60).map((e) => <tr key={e.id}>
                  <td className="small" style={{ whiteSpace: "nowrap" }}>{fmtDate(e.at)} · {e.at.slice(11, 16)}</td>
                  <td><code className="small"><b>{e.event}</b></code> <Pill tone="lilac">{e.type}</Pill></td>
                  <td>{e.user}</td><td className="muted">{e.detail}</td>
                  <td><Pill tone={e.platform === "iOS" ? "teal" : "orange"}>{e.platform}</Pill></td>
                </tr>)}
              </Table>)}
            {events.length > 60 && <p className="muted small">Showing the latest 60 of {events.length}. Narrow the range or type to see the rest.</p>}
          </Card>
          <div style={{ height: 16 }} />
          <Card title="Event dictionary" accent="#3FA45B">
            <p className="muted small" style={{ marginTop: 0 }}>The full list of events the app may send. The rule behind the table: <b>no medical text, ever</b> — counts and categories are enough to run the product.</p>
            <Table head={["Event", "What it means", "Properties allowed", "Personal data"]}>
              {data.eventDictionary.map((e) => <tr key={e.event}>
                <td><code style={{ fontSize: 12.5, fontWeight: 700 }}>{e.event}</code></td>
                <td>{e.description}</td><td className="muted">{e.properties}</td>
                <td><Pill tone={/none|no |never|only/i.test(e.pii) ? "green" : "amber"}>{e.pii}</Pill></td></tr>)}
            </Table>
          </Card>
        </>}

        {tab === "features" && <Grid cols={2}>
          <Card title={`Feature usage (${data.featureUsage.length} features)`} accent="#8B7CF6">
            <p className="muted small" style={{ marginTop: 0 }}>Operational truth from Postgres — rows created and actions completed, not taps. It undercounts browsing and never overcounts care.</p>
            {data.featureUsage.length === 0 ? <Empty text="Nothing logged in this range." /> : <Hbars data={data.featureUsage} />}
          </Card>
          <Card title="Countries" accent="#EF7FA6">
            <p className="muted small" style={{ marginTop: 0 }}>UK and Ireland at launch. Country comes from the account, so it stays right when someone travels.</p>
            {data.countries.length === 0 ? <Empty text="No accounts in this range." /> : <Hbars data={data.countries.map((c) => ({ ...c, label: /^[A-Z]{2}$/.test(c.label) ? countryLabel(c.label) : c.label }))} />}
          </Card>
        </Grid>}

        {tab === "funnel" && <Grid cols={2}>
          <Card title="Activation funnel" accent="#F07D1A">
            <p className="muted small" style={{ marginTop: 0 }}>Percentages are of the previous step. Adding a first pet matters most; a signup without one is just an email address.</p>
            <Funnel steps={data.funnel} />
          </Card>
          <Card title="Care funnel" accent="#1FA8A0">
            <p className="muted small" style={{ marginTop: 0 }}>Whether PawCare becomes a habit: a reminder sent, delivered, care logged again. This predicts renewal better than signups do.</p>
            {data.careFunnel.length ? <Funnel steps={data.careFunnel} /> : <Empty text="No care activity in this range." />}
          </Card>
        </Grid>}

        {tab === "retention" && <Card title="Retention by signup cohort" accent="#E8B33C">
          <p className="muted small" style={{ marginTop: 0 }}>Share of each cohort still doing care actions in each week after signup. Directional: true retention — sessions, screens, paywall exposure — belongs to PostHog EU once connected. Blank cells are weeks that haven’t happened yet.</p>
          {data.retention.length === 0 ? <Empty text="No cohorts old enough to measure yet." /> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Cohort</th><th>Owners</th>{Array.from({ length: weeks }, (_, i) => <th key={i} style={{ textAlign: "center" }}>W{i}</th>)}</tr></thead>
              <tbody>{data.retention.map((r) => <tr key={r.cohort}>
                <td><b>{r.cohort}</b></td><td>{r.size.toLocaleString()}</td>
                {Array.from({ length: weeks }, (_, i) => { const v = r.weeks[i]; return (
                  <td key={i} style={{ padding: 4 }}>{v == null
                    ? <div className="heat" style={{ background: "#F5EEE2", color: "var(--muted)" }}>·</div>
                    : <div className="heat" style={heatStyle(v)} title={`${r.cohort}, week ${i}: ${v}%`}>{v}%</div>}</td>); })}
              </tr>)}</tbody>
            </table></div>)}
        </Card>}
      </>}
    </Page>
  );
}
