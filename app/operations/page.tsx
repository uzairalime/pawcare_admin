"use client";
// Operations: jobs, webhooks, backups, versions, usage and integrations.
// Several of these stay honestly blank until the Supabase project exists —
// a made-up database size would be worse than a dash.
import { useState } from "react";
import { repo } from "@/lib/repository";
import { invalidate, qk, useQuery } from "@/lib/cache";
import { useRange } from "@/lib/range";
import { Card, Empty, Grid, Kpis, Loading, Notice, Page, Pill, Table, daysUntil, fmtDate, toast, toneFor } from "@/components/ui";

const fmtTime = (d: string) => {
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? d : t.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";
};
const pretty = (s: string) => s.replace(/_/g, " ");

function Replay({ id, status }: { id: string; status: string }) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  if (status !== "failed") return <span className="muted small">—</span>;
  return <div>
    <button className="btn small" disabled={busy} onClick={async () => {
      setBusy(true); setErr("");
      try { await repo().replayWebhook(id); invalidate("operations"); invalidate("subscriptions"); invalidate("audit"); toast("Webhook queued for replay", "Idempotent — a duplicate won't grant anything twice."); }
      catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
    }}>{busy ? "Replaying…" : "Replay"}</button>
    {err && <div className="err">{err}</div>}
  </div>;
}

export default function OperationsPage() {
  const { range, label } = useRange();
  const { data, loading, error } = useQuery(qk("operations", { ...range }), () => repo().operations(range));

  if (loading || error || !data) return <Page title="Operations" sub="Jobs, webhooks, backups and what's actually connected."><Loading error={error} /></Page>;

  const failedJobs = data.jobs.filter((j) => j.status === "failed");
  const restoreDates = data.backups.map((b) => b.restoreTested).filter((d): d is string => !!d).sort();
  const lastRestore = restoreDates[restoreDates.length - 1] ?? null;
  const restoreAge = lastRestore ? -daysUntil(lastRestore) : null;
  const restoreStale = restoreAge == null || restoreAge > 30;
  const notConnected = data.integrations.filter((i) => i.status !== "connected").length;

  return <Page title="Operations"
    sub={`KPIs and webhook deliveries follow the global range (${label}). Jobs, backups, versions and integrations are current state — they don't change because you picked a different month.`}>
    <Kpis items={data.kpis} />
    {failedJobs.length > 0 && <Notice tone="red"><b>{failedJobs.map((j) => j.name).join(", ")} failed on its last run</b> ({fmtTime(failedJobs[0].lastRun)}, {failedJobs[0].rows} rows written). Reminder jobs failing quietly is the one outage users feel, so this sits at the top.</Notice>}

    <Grid cols={2}>
      <Card title="Scheduled jobs" accent="#1FA8A0">
        {data.jobs.length === 0 ? <Empty text="No job runs recorded yet." /> :
        <Table head={["Job", "Last run", "Status", "Took", "Rows"]}>
          {data.jobs.map((j) => <tr key={j.name}>
            <td><code className="small"><b>{j.name}</b></code></td>
            <td className="small">{fmtTime(j.lastRun)}</td>
            <td><Pill tone={toneFor(j.status)}>{j.status}</Pill></td>
            <td>{j.durationMs >= 1000 ? `${(j.durationMs / 1000).toFixed(1)}s` : `${j.durationMs}ms`}</td>
            <td>{j.rows.toLocaleString()}</td>
          </tr>)}
        </Table>}
        <p className="muted small" style={{ marginBottom: 0 }}>Doses and reminders are generated ahead of time by these jobs, which is why a failed run matters even when the app looks fine. Duration creeping up week on week is the early warning worth watching.</p>
      </Card>

      <Card title="Webhook deliveries" accent="#8B7CF6">
        {data.webhooks.length === 0 ? <Empty text="No webhook deliveries in this range. RevenueCat isn't connected yet, so there may simply be nothing to deliver." /> :
        <Table head={["Event", "Received", "Status", ""]}>
          {data.webhooks.map((w) => <tr key={w.id}>
            <td><code className="small"><b>{w.type}</b></code><div className="muted small">{w.id}</div></td>
            <td className="small">{fmtTime(w.at)}</td>
            <td><Pill tone={toneFor(w.status)}>{w.status}</Pill></td>
            <td><Replay id={w.id} status={w.status} /></td>
          </tr>)}
        </Table>}
        <p className="muted small" style={{ marginBottom: 0 }}>Replay is safe to press: processing is idempotent, so a duplicate gets recognised and dropped rather than granting anything twice. Only failed deliveries offer the button.</p>
      </Card>
    </Grid>

    <Grid cols={2}>
      <Card title="Backups & restore tests" accent="#D64545">
        {restoreStale && <Notice tone="red"><b>{lastRestore ? `Last restore test was ${restoreAge} days ago (${fmtDate(lastRestore)}).` : "No restore test on record."}</b> A backup never restored is a hope. Test one into a scratch project, check a pet, a document and a reminder came back, then record it.</Notice>}
        {!restoreStale && <Notice tone="teal">Last restore test {fmtDate(lastRestore)} — inside the 30-day window. Keep it that way.</Notice>}
        <Table head={["Backup", "Kind", "Status", "Restore tested"]}>
          {data.backups.map((b, i) => <tr key={`${b.at}-${i}`}>
            <td className="small"><b>{fmtTime(b.at)}</b></td><td className="small">{b.kind}</td>
            <td><Pill tone={b.status === "demo record" ? "amber" : toneFor(b.status)}>{b.status}</Pill></td>
            <td>{b.restoreTested ? fmtDate(b.restoreTested) : <span className="muted">—</span>}</td>
          </tr>)}
        </Table>
        <RestoreTestScheduler scheduled={data.restoreTestScheduled} />
        <p className="muted small" style={{ marginBottom: 0 }}>Daily backups arrive with the Supabase Pro project; until that exists these are demo records and say so. The 30-day flag is the part to keep — it&apos;s the difference between having backups and believing you do.</p>
      </Card>

      <Card title="App versions in the wild" accent="#F07D1A">
        {data.versions.length === 0 ? <Empty text="No devices have reported a version yet." /> : <>
          <div className="hbars">{data.versions.map((v) => <div className="hbar" key={v.version}>
            <span>{v.version} · {v.share}%</span><div className="track"><div style={{ width: `${v.share}%`, background: "#7a5aa6" }} /></div><b>{v.users}</b></div>)}</div>
          <div style={{ height: 14 }} />
          <Table head={["Version", "Platform", "Users", "Share", "Released"]}>
            {data.versions.map((v) => <tr key={`${v.version}-${v.platform}`}>
              <td><b>{v.version}</b></td><td className="muted">{v.platform}</td>
              <td>{v.users.toLocaleString()}</td>
              <td><Pill tone={v.share >= 50 ? "green" : v.share >= 10 ? "amber" : "neutral"}>{v.share}%</Pill></td>
              <td>{fmtDate(v.released)}</td>
            </tr>)}
          </Table>
          <p className="muted small" style={{ marginBottom: 0 }}>Check this before raising the minimum version in Settings — the tail here is exactly the people a forced upgrade would lock out, pets&apos; reminders included.</p>
        </>}
      </Card>
    </Grid>

    <Grid cols={2}>
      <Card title="Usage & cost" accent="#E8B33C">
        <Table head={["Resource", "Used", "Plan limit", ""]}>
          {data.usage.map((u) => <tr key={u.label}>
            <td><b>{u.label}</b></td>
            <td>{u.used === "—" ? <span className="muted">— not measured yet</span> : u.used}</td>
            <td className="muted">{u.limit}</td>
            <td style={{ minWidth: 110 }}><div className="track"><div style={{ width: `${Math.min(100, u.pct)}%`, background: u.pct > 80 ? "#D64545" : "#1FA8A0" }} /></div></td>
          </tr>)}
        </Table>
        <p className="muted small" style={{ marginBottom: 0 }}>Blank on purpose. There&apos;s no Supabase project yet, so there&apos;s no database size, no storage total and no bill to report — the limits shown are the Pro plan we intend to land on. These fill in from the project itself once it exists; nobody types them in.</p>
      </Card>

      <Card title="What a bad day looks like" accent="#EF7FA6">
        <ul className="small" style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 8 }}>
          <li><b>Reminder job failed</b> — doses still show in the app, but pushes don&apos;t go out. Fix the job first, apologise second.</li>
          <li><b>Webhook failed</b> — someone paid and the entitlement didn&apos;t land. Replay it; if it fails twice, check RevenueCat before touching anything by hand.</li>
          <li><b>Restore test stale</b> — not an outage, just an unknown. Schedule it while things are calm.</li>
          <li><b>Anything involving public links</b> — that&apos;s Trust &amp; Safety, and if data was exposed it becomes a Privacy incident with the 72-hour clock.</li>
        </ul>
      </Card>
    </Grid>

    <Card title="Crashes & errors" accent="#D64545">
      {data.crashes.connected && data.crashes.issues.length ? (
        <Table head={["Issue", "Events", "Users", "Last seen"]}>
          {data.crashes.issues.map((i) => <tr key={i.title}><td><b>{i.title}</b></td><td>{i.events}</td><td>{i.users}</td><td>{fmtDate(i.lastSeen)}</td></tr>)}
        </Table>
      ) : <><Pill tone="neutral">Sentry EU not connected</Pill>
        <p className="small" style={{ marginBottom: 0, marginTop: 10 }}>{data.crashes.note}</p></>}
    </Card>
    <div style={{ height: 16 }} />
    <Card title={`Integrations (${notConnected} of ${data.integrations.length} not connected yet)`} accent="#3FA45B">
      <Grid cols={3}>
        {data.integrations.map((i) => <div key={i.name} style={{ background: "var(--cream)", border: "1px solid var(--line)", borderRadius: 16, padding: 16 }}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <b>{i.name}</b>
            <Pill tone={i.status === "connected" ? "green" : i.status === "degraded" ? "red" : "neutral"}>{pretty(i.status)}</Pill>
          </div>
          <div className="small" style={{ marginTop: 6, fontWeight: 600 }}>{i.purpose}</div>
          <p className="muted small" style={{ marginBottom: 0 }}>{i.detail}</p>
          {i.href && <p className="small" style={{ marginBottom: 0 }}><a href={i.href} target="_blank" rel="noreferrer" style={{ fontWeight: 700, color: "#B85E08" }}>Open dashboard ↗</a></p>}
        </div>)}
      </Grid>
      <p className="muted small" style={{ marginBottom: 0 }}>Supabase, RevenueCat, PostHog EU, Sentry EU, FCM/APNs and Resend — with their real status, which today is mostly &quot;not connected&quot;. Secrets never render on this page, not even masked: keys live in the project configuration, and the browser only ever holds the anon key plus your own signed-in session.</p>
    </Card>
  </Page>;
}

function RestoreTestScheduler({ scheduled }: { scheduled: string | null }) {
  const [date, setDate] = useState(scheduled ?? "");
  return <div className="row" style={{ margin: "12px 0" }}>
    <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={{ width: "auto" }} aria-label="Restore test date" />
    <button className="btn small primary" disabled={!date} onClick={async () => { await repo().scheduleRestoreTest(date); invalidate("operations"); invalidate("audit"); toast("Restore test scheduled", `${date} — test into a scratch project and check a pet, a document and a reminder came back.`); }}>
      Schedule restore test</button>
    {scheduled && <Pill tone="teal">Scheduled: {fmtDate(scheduled)}</Pill>}
  </div>;
}
