"use client";
// Trust & Safety: the public surfaces (QR tags, sitter links, waitlist, OTP)
// and the gateway that stands in front of all of them. Direct anonymous
// database access is revoked in the schema, so this page is about limits,
// blocks and anomalies — not about patching holes.
import { repo } from "@/lib/repository";
import { invalidate, qk, useQuery } from "@/lib/cache";
import { useRange } from "@/lib/range";
import { useState } from "react";
import { Bars, Card, Empty, Grid, Kpis, Loading, Notice, Page, Pill, QrAlertsCard, ReasonButton, Table, Toggle, fmtDate, toast, toneFor } from "@/components/ui";

const SEV: Record<string, string> = { high: "#D64545", medium: "#D9930D", low: "#1FA8A0" };

export default function TrustPage() {
  const { range, label } = useRange();
  const { data, loading, error } = useQuery(qk("trust", { ...range }), () => repo().trust(range));

  if (loading || error || !data) return <Page title="Trust & Safety" sub="Public links, rate limits and blocks."><Loading error={error} /></Page>;

  const activeBlocks = data.blocks.filter((b) => b.active).length;

  return <Page title="Trust & Safety"
    sub={`QR tags and sitter links are the only doors that open without an account, so they get watched properly. Events and anomalies follow the global range (${label}); limits and blocks are current state.`}>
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
    <Card title={`Abuse reports (${data.abuseReports.filter((x) => x.status === "open").length} open)`} accent="#D64545">
      {data.abuseReports.length === 0 ? <Empty text="No abuse reports. The gateway is handling the noise on its own." /> :
      <Table head={["Surface", "Target", "What happened", "When", "Severity", "Status", ""]}>
        {data.abuseReports.map((x) => <tr key={x.id}>
          <td><Pill tone="lilac">{x.surface}</Pill></td><td><code className="small">{x.target}</code></td>
          <td className="small">{x.detail}</td><td>{fmtDate(x.at)}</td>
          <td><Pill tone={toneFor(x.severity)}>{x.severity}</Pill></td>
          <td><Pill tone={x.status === "open" ? "amber" : "green"}>{x.status}</Pill></td>
          <td>{x.status === "open" && <button className="btn small primary" onClick={async () => { await repo().resolveAbuse(x.id); invalidate("trust"); invalidate("audit"); toast("Report resolved", "The record stays — resolving isn't deleting."); }}>Resolve</button>}</td>
        </tr>)}
      </Table>}
    </Card>
    <div style={{ height: 16 }} />
    <QrAlertsCard alerts={data.qrAlerts} title="Lost-pet alerts" />
  </Page>;
}

function RateLimits({ rules: initial }: { rules: { surface: string; limit: string; window: string; enabled: boolean }[] }) {
  const [rules, setRules] = useState(initial); const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(rules) !== JSON.stringify(initial);
  return <Card title="Rate-limit rules" accent="#F07D1A">
    <Table head={["Surface", "Limit", "Window", "Enforcing"]}>
      {rules.map((r, i) => <tr key={r.surface}>
        <td><b>{r.surface}</b></td>
        <td><input value={r.limit} aria-label={`Limit for ${r.surface}`} style={{ width: 150 }}
          onChange={(e) => setRules((x) => x.map((y, j) => j === i ? { ...y, limit: e.target.value } : y))} /></td>
        <td><input value={r.window} aria-label={`Window for ${r.surface}`} style={{ width: 190 }}
          onChange={(e) => setRules((x) => x.map((y, j) => j === i ? { ...y, window: e.target.value } : y))} /></td>
        <td><Toggle on={r.enabled} label={r.enabled ? "Enforcing" : "Off"}
          onChange={(v) => setRules((x) => x.map((y, j) => j === i ? { ...y, enabled: v } : y))} /></td>
      </tr>)}
    </Table>
    <div className="row" style={{ marginTop: 12 }}>
      <button className="btn primary" disabled={busy || !dirty} onClick={async () => {
        setBusy(true); try { await repo().saveRateLimits(rules); invalidate("trust"); invalidate("audit"); toast("Rate limits saved", "The gateway picks these up immediately. Audited."); }
        finally { setBusy(false); }
      }}>{busy ? "Saving…" : "Save rate limits"}</button>
      {dirty && <button className="btn" onClick={() => setRules(initial)}>Discard</button>}
    </div>
    <p className="muted small" style={{ marginBottom: 0 }}>All four surfaces — QR, sitter, waitlist and email OTP — run through the same gateway. Turning a limit off is a deliberate, audited change, and the gateway still hashes IPs and honours revocations whatever these say.</p>
  </Card>;
}
