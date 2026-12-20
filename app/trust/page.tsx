"use client";
// Trust & Safety: the queues a person works (safety cases, appeals,
// scheduled deletions), plus the public surfaces and the gateway in front of
// them. Each tab loads on its own, so a moderation view that isn't applied
// live yet can't take the rate limits down with it.
import { RATE_SURFACES, checkRateLimits, windowLabel, type RateLimitRule } from "@/lib/app-settings";
import { repo } from "@/lib/repository";
import { invalidate, qk, useQuery } from "@/lib/cache";
import { useRange } from "@/lib/range";
import { useState } from "react";
import { Bars, Card, Empty, Grid, Kpis, Loading, Notice, Page, Pill, QrAlertsCard, ReasonButton, Table, Tabs, Toggle, fmtDate, toast, toneFor } from "@/components/ui";
import { AppealsView, DeletionsView, SafetyQueueView } from "@/components/trust-queues";

const SEV: Record<string, string> = { high: "#D64545", medium: "#D9930D", low: "#1FA8A0" };

type Tab = "safety" | "appeals" | "deletions" | "doors";

export default function TrustPage() {
  const [tab, setTab] = useState<Tab>("safety");
  const { data: safety } = useQuery(qk("safety"), () => repo().safetyQueue());
  const { data: appeals } = useQuery(qk("appeals"), () => repo().appeals());
  const open = safety?.cases.filter((c) => !c.resolvedAt).length;
  const overdue = appeals?.filter((a) => a.isOverdue).length ?? 0;
  const waiting = appeals?.filter((a) => a.status === "pending").length;
  return <Page title="Trust & Safety"
    sub="Records are never hostage, and friction is automated while punishment isn't. Everything here is a person's decision, with a reason and an audit row.">
    {overdue > 0 && tab !== "appeals" && <Notice tone="red">
      <b>{overdue} appeal{overdue === 1 ? " is" : "s are"} past the five-working-day promise.</b>{" "}
      <button className="btn small" onClick={() => setTab("appeals")}>Decide them</button></Notice>}
    <Tabs value={tab} onChange={setTab} tabs={[
      { key: "safety" as const, label: `Safety queue${open != null ? ` (${open} open)` : ""}` },
      { key: "appeals" as const, label: `Appeals${waiting != null ? ` (${waiting}${overdue ? `, ${overdue} overdue` : ""})` : ""}` },
      { key: "deletions" as const, label: "Scheduled deletions" },
      { key: "doors" as const, label: "Public doors & limits" },
    ]} />
    {tab === "safety" && <SafetyQueueView />}
    {tab === "appeals" && <AppealsView />}
    {tab === "deletions" && <DeletionsView />}
    {tab === "doors" && <PublicDoors />}
  </Page>;
}

function PublicDoors() {
  const { range, label } = useRange();
  const { data, loading, error } = useQuery(qk("trust", { ...range }), () => repo().trust(range));
  if (loading || error || !data) return <Loading error={error} />;
  const activeBlocks = data.blocks.filter((b) => b.active).length;
  return <>
    <p className="muted small">QR tags and sitter links are the only doors that open without an account, so they get watched properly. Events and anomalies follow the global range ({label}); limits and blocks are current state.</p>
    <Kpis items={data.kpis} />

    <Grid cols={2}>
      <Card title="Public-link events" accent="#8B7CF6">
        <Bars data={data.events} color="#8B7CF6" />
        <p className="muted small" style={{ marginBottom: 0, marginTop: 10 }}>QR scans, sitter-link opens and waitlist hits in the selected range. A spike here isn&apos;t automatically abuse — a genuinely lost dog produces one too — which is why the anomalies below carry context instead of just counts.</p>
      </Card>

      <Card title="How the public doors work" accent="#1FA8A0">
        <Notice tone="teal"><b>Direct anonymous access is revoked.</b> The anon key can&apos;t read a single table. Every public surface goes through the rate-limited gateway, which checks the link or tag, counts the request, and returns only what that surface is allowed to show.</Notice>
        <ul className="small" style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 8 }}>
          <li><b>IPs are hashed, never stored raw.</b> Limits and blocks work on the hash, so we can stop a scraper without keeping a log of where people were.</li>
          <li><b>Revoking a sitter link or disabling a QR tag takes effect immediately</b> — the gateway checks status on every request, so there&apos;s no cache to wait out and no &quot;within 24 hours&quot; small print.</li>
          <li><b>QR pages show the minimum</b> a finder needs, and medical detail never rides along on a public link.</li>
          <li><b>Every block and lift needs a reason</b> and lands in the append-only audit log.</li>
        </ul>
      </Card>
    </Grid>

    <RateLimits key={JSON.stringify(data.rules)} rules={data.rules} />
    <div style={{ height: 16 }} />
    <Grid cols={2}>
      <Card title={`Blocks (${activeBlocks} active)`} accent="#D64545">
        {data.blocks.length === 0 ? <Empty text="No blocks. The limiter is handling things on its own." /> :
        <Table head={["Surface", "Target", "Why", "Since", "State", ""]}>
          {data.blocks.map((b) => <tr key={b.id}>
            <td><Pill tone="lilac">{b.surface}</Pill></td>
            <td><code className="small">{b.target}</code></td>
            <td className="small">{b.reason}</td>
            <td>{fmtDate(b.at)}</td>
            <td><Pill tone={b.active ? "red" : "neutral"}>{b.active ? "Blocked" : "Lifted"}</Pill></td>
            <td><ReasonButton
              label={b.active ? "Lift block" : "Reinstate"}
              title={b.active ? `Lift the ${b.surface} block on ${b.target}?` : `Reinstate the ${b.surface} block on ${b.target}?`}
              danger={!b.active}
              onConfirm={async (reason) => { await repo().setBlock(b.id, !b.active, reason); invalidate("trust"); invalidate("audit"); }}
            /></td>
          </tr>)}
        </Table>}
        <p className="muted small" style={{ marginBottom: 0 }}>Targets are IP hashes and link IDs — that&apos;s all we hold, and it&apos;s enough. Lifting a block doesn&apos;t erase it; the record and your reason both stay.</p>
      </Card>

      <Card title="Anomalies in this range" accent="#EF7FA6">
        {data.anomalies.length === 0 ? <Empty text="Nothing unusual in the selected range. Widen the range to see earlier anomalies." /> :
          data.anomalies.map((a, i) => <div className="alert-row" key={`${a.at}-${a.surface}-${i}`}>
            <span className="sev" style={{ background: SEV[a.severity] ?? "#8A7B6B" }} />
            <div style={{ minWidth: 0 }}>
              <div className="row"><b>{a.surface}</b><Pill tone={toneFor(a.severity)}>{a.severity}</Pill><span className="muted small">{fmtDate(a.at)}</span></div>
              <div className="small" style={{ marginTop: 3 }}>{a.detail}</div>
            </div>
          </div>)}
        <p className="muted small" style={{ marginBottom: 0, marginTop: 10 }}>Anomalies say what happened and whether the limiter held. If one ever reads &quot;the limiter didn&apos;t hold&quot;, that&apos;s an incident, and it belongs on the Privacy page with the 72-hour clock running.</p>
      </Card>
    </Grid>
    <div style={{ height: 16 }} />
    <QrAlertsCard alerts={data.qrAlerts} title="Lost-pet alerts" />
  </>;
}

function RateLimits({ rules: initial }: { rules: RateLimitRule[] }) {
  const [rules, setRules] = useState(initial); const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dirty = JSON.stringify(rules) !== JSON.stringify(initial);
  const problem = (() => { try { checkRateLimits(rules); return ""; } catch (e) { return e instanceof Error ? e.message : String(e); } })();
  const set = (i: number, patch: Partial<RateLimitRule>) =>
    setRules((x) => x.map((y, j) => j === i ? { ...y, ...patch } : y));
  return <Card title="Rate-limit rules" accent="#F07D1A">
    <p className="muted small" style={{ marginTop: 0 }}>
      The eight surfaces <code>public-links</code> really checks, as numbers rather than free
      text — guessing at &ldquo;per hour / IP hash&rdquo; could quietly change a real window.
      Bounds live in SQL too: 1 to 10,000 requests in a window of 60 seconds to a day.
    </p>
    <Table head={["Surface", "Requests allowed", "Window (seconds)", "That reads as", "Enforcing"]}>
      {rules.map((r, i) => <tr key={r.surface} style={JSON.stringify(r) !== JSON.stringify(initial[i]) ? { background: "#FFF3E4" } : undefined}>
        <td><b>{RATE_SURFACES[r.surface] ?? r.surface}</b><div className="muted small"><code>{r.surface}</code></div></td>
        <td><input type="number" min={1} max={10000} step={1} style={{ width: 120 }}
          value={Number.isFinite(r.maxRequests) ? r.maxRequests : ""}
          aria-label={`Requests allowed for ${r.surface}`}
          onChange={(e) => set(i, { maxRequests: e.target.value === "" ? Number.NaN : Number(e.target.value) })} /></td>
        <td><input type="number" min={60} max={86400} step={60} style={{ width: 130 }}
          value={Number.isFinite(r.windowSeconds) ? r.windowSeconds : ""}
          aria-label={`Window in seconds for ${r.surface}`}
          onChange={(e) => set(i, { windowSeconds: e.target.value === "" ? Number.NaN : Number(e.target.value) })} /></td>
        <td className="muted small">{Number.isFinite(r.maxRequests) && Number.isFinite(r.windowSeconds)
          ? `${r.maxRequests} per ${windowLabel(r.windowSeconds)}, by IP hash and token hash` : "—"}</td>
        <td><Toggle on={r.enabled} label={r.enabled ? "Enforcing" : "Off"}
          onChange={(v) => set(i, { enabled: v })} /></td>
      </tr>)}
    </Table>
    {problem && dirty && <p className="err" role="alert" style={{ marginTop: 10 }}>{problem}</p>}
    {error && <p className="err" role="alert" style={{ marginTop: 10 }}>{error}</p>}
    <div className="row" style={{ marginTop: 12 }}>
      <button className="btn primary" disabled={busy || !dirty || Boolean(problem)} onClick={async () => {
        setBusy(true); setError("");
        try { await repo().saveRateLimits(rules); invalidate("trust"); invalidate("audit"); invalidate("app-settings");
          toast("Rate limits saved", "The gateway reads these on every request, so they apply immediately. Each row is audited with before and after."); }
        catch (e) { setError(e instanceof Error ? e.message : String(e)); }
        finally { setBusy(false); }
      }}>{busy ? "Saving…" : "Save rate limits"}</button>
      {dirty && <button className="btn" onClick={() => { setRules(initial); setError(""); }}>Discard</button>}
    </div>
    <div className="locked" style={{ marginTop: 14 }}>
      <b className="small">There&apos;s no email-code limit here</b>
      <p className="muted small" style={{ margin: "6px 0 0" }}>
        An <code>otp</code> row still exists in the table and no PawCare code checks it, because
        Supabase Auth owns code length, expiry and rate limits. The old editor offered it anyway,
        which meant a save that changed nothing; SQL now refuses a payload carrying it, and this
        screen never sends one. Tune email codes in the Supabase Auth settings.
      </p>
    </div>
    <p className="muted small" style={{ marginBottom: 0 }}>
      Turning a limit off is a deliberate, audited change, and the gateway still hashes IPs and
      honours revocations whatever these say. Remember what a busy tag looks like, though: a
      genuinely lost dog produces a burst of scans too, so a limit tight enough to stop a scraper
      can also stop the neighbour who found her.
    </p>
  </Card>;
}
