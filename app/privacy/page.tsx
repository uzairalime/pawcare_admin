"use client";
// Privacy: the legal clocks first, the paperwork second. Deadlines are
// computed by a database trigger (one month from receipt), so there is
// deliberately no date field anywhere on this page.
import { useState } from "react";
import { repo } from "@/lib/repository";
import { invalidate, qk, useQuery } from "@/lib/cache";
import { useRange } from "@/lib/range";
import type { DataRequest } from "@/lib/types";
import { Card, Empty, Grid, Kpis, Loading, Notice, Page, Pill, Table, daysUntil, fmtDate, toast, toneFor } from "@/components/ui";

const OPEN: DataRequest["status"][] = ["received", "in_progress"];
const STATUSES: DataRequest["status"][] = ["received", "in_progress", "completed", "rejected"];
const pretty = (s: string) => s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

function Deadline({ r }: { r: DataRequest }) {
  if (!OPEN.includes(r.status)) return <span className="muted">Closed</span>;
  const d = daysUntil(r.due);
  if (d < 0) return <Pill tone="red">{Math.abs(d)}d overdue</Pill>;
  if (d <= 7) return <Pill tone="red">{d === 0 ? "Due today" : `${d}d left`}</Pill>;
  if (d <= 14) return <Pill tone="amber">{d}d left</Pill>;
  return <Pill tone="green">{d}d left</Pill>;
}

function RequestAction({ r }: { r: DataRequest }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<DataRequest["status"]>(r.status);
  const [evidence, setEvidence] = useState(r.evidence ?? "");
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const closing = status === "completed" || status === "rejected";
  if (!open) return <div className="row">
    {r.status === "received" && <button className="btn small primary" disabled={busy} onClick={async () => { setBusy(true); try { await repo().updateDataRequest(r.id, "in_progress", "Identity verified"); invalidate("privacy"); invalidate("audit"); toast("Verified & started", "The one-month clock keeps running from receipt."); } finally { setBusy(false); } }}>Verify &amp; start</button>}
    {r.status === "in_progress" && <button className="btn small primary" onClick={() => { setStatus("completed"); setOpen(true); }}>Complete</button>}
    <button className="btn small" onClick={() => setOpen(true)}>Update</button>
  </div>;
  return <div className="reason-box">
    <b>{pretty(r.type)} request — {r.user}</b>
    <div><label>Status</label>
      <select value={status} onChange={(e) => setStatus(e.target.value as DataRequest["status"])}>
        {STATUSES.map((s) => <option key={s} value={s}>{pretty(s)}</option>)}
      </select></div>
    <div><label>Evidence{closing ? " (required to close)" : " (optional for now)"}</label>
      <textarea rows={3} value={evidence} onChange={(e) => setEvidence(e.target.value)}
        placeholder="What was actually done — e.g. export delivered 12 Dec, account erased incl. storage, or why this was rejected" /></div>
    <span className="muted small">The {fmtDate(r.due)} deadline isn&apos;t in this form on purpose: a trigger sets it from the received date, and nobody can move it.</span>
    {err && <span className="err">{err}</span>}
    <div className="row">
      <button className="btn small primary" disabled={busy || (closing && evidence.trim().length < 8)} onClick={async () => {
        setBusy(true); setErr("");
        try { await repo().updateDataRequest(r.id, status, evidence.trim() || undefined); invalidate("privacy"); invalidate("audit"); setOpen(false); }
        catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
      }}>{busy ? "Saving…" : "Save"}</button>
      <button className="btn small" onClick={() => setOpen(false)}>Cancel</button>
    </div>
  </div>;
}

function IcoClock({ due }: { due: string }) {
  const t = Date.parse(due);
  if (Number.isNaN(t)) return <span className="muted">{due}</span>;
  const hours = Math.round((t - Date.now()) / 3600000);
  return hours < 0
    ? <Pill tone="red">72h clock: {Math.abs(hours)}h past due</Pill>
    : <Pill tone={hours <= 24 ? "red" : "amber"}>72h clock: {hours}h left</Pill>;
}

export default function PrivacyPage() {
  const { range, label } = useRange();
  const { data, loading, error } = useQuery(qk("privacy", { ...range }), () => repo().privacy(range));
  const [filter, setFilter] = useState("all");

  if (loading || error || !data) return <Page title="Privacy" sub="Data requests, incidents and the clocks the law puts on them."><Loading error={error} /></Page>;

  const open = data.requests.filter((r) => OPEN.includes(r.status)).sort((a, b) => a.due.localeCompare(b.due));
  const urgent = open.filter((r) => daysUntil(r.due) <= 7);
  const shown = data.requests
    .filter((r) => filter === "all" || (filter === "open" ? OPEN.includes(r.status) : r.status === filter || r.type === filter))
    .sort((a, b) => (OPEN.includes(a.status) === OPEN.includes(b.status) ? a.due.localeCompare(b.due) : OPEN.includes(a.status) ? -1 : 1));

  return <Page title="Privacy"
    sub={`One-month legal deadlines, the 72-hour ICO clock, and what we keep for how long. KPIs follow the global range (${label}); open requests always show, whatever the range — a deadline doesn't disappear because you filtered it out.`}>
    <Kpis items={data.kpis} />
    {urgent.length > 0 && <Notice tone="red"><b>{urgent.length} request{urgent.length === 1 ? "" : "s"} due within 7 days</b> (or already overdue): {urgent.map((r) => `${r.user} — ${r.type}, due ${fmtDate(r.due)}`).join("; ")}. These come before everything else on this page.</Notice>}

    <Card title="Data-request queue" accent="#EF7FA6">
      <div className="filters">
        <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter requests">
          <option value="all">All requests</option><option value="open">Open only</option>
          {STATUSES.map((s) => <option key={s} value={s}>{pretty(s)}</option>)}
          <option value="access">Access</option><option value="erasure">Erasure</option>
          <option value="rectification">Rectification</option><option value="export">Export</option>
        </select>
        <span className="muted small">{open.length} open · deadline = one month from receipt, computed by trigger, uneditable</span>
      </div>
      {shown.length === 0 ? <Empty text="No requests match this filter in the selected range." /> :
      <Table head={["Person", "Type", "Received", "Legal deadline", "Countdown", "Status", "Evidence", ""]}>
        {shown.map((r) => <tr key={r.id}>
          <td><b>{r.user}</b><div className="muted small">{r.email}</div></td>
          <td><Pill tone={toneFor(r.type)}>{r.type}</Pill></td>
          <td>{fmtDate(r.received)}</td>
          <td><b>{fmtDate(r.due)}</b><div className="muted small">trigger-set</div></td>
          <td><Deadline r={r} /></td>
          <td><Pill tone={toneFor(r.status)}>{pretty(r.status)}</Pill></td>
          <td className="small">{r.evidence ?? <span className="muted">Nothing recorded yet</span>}</td>
          <td><RequestAction key={`${r.id}-${r.status}`} r={r} /></td>
        </tr>)}
      </Table>}
      <p className="muted small" style={{ marginBottom: 0 }}>Closing a request needs evidence of what was actually done, and every update lands in the append-only audit log. Erasure covers storage too, not just rows; closed evidence gets pseudonymised rather than kept with the person&apos;s name on it.</p>
    </Card>

    <div style={{ height: 16 }} />
    <Grid cols={2}>
      <Card title="Incidents — the 72-hour ICO clock" accent="#D64545">
        {data.incidents.length === 0 ? <Empty text="No incidents recorded." /> :
        <Table head={["Incident", "Discovered", "ICO deadline", "Risk", "Status"]}>
          {data.incidents.map((i) => <tr key={i.id}>
            <td><b>{i.title}</b></td><td>{fmtDate(i.discovered)}</td>
            <td><IcoClock due={i.icoDue} /></td>
            <td>{i.risk === "—" ? "—" : <Pill tone={toneFor(i.risk)}>{i.risk}</Pill>}</td>
            <td><Pill tone={i.status === "none" ? "green" : toneFor(i.status)}>{pretty(i.status)}</Pill></td>
          </tr>)}
        </Table>}
        <p className="muted small" style={{ marginBottom: 0 }}>If a breach risks people&apos;s rights, the ICO hears about it within 72 hours of discovery — not of confirmation, not of the fix. The clock above starts the moment an incident is recorded, and &quot;no incidents&quot; stays on screen as a plain statement rather than an empty table.</p>
      </Card>

      <Card title="Break-glass access" accent="#8B7CF6">
        <div className="stat-list">
          <div><span>Break-glass events in the audit log</span><b>{data.breakGlassCount}</b></div>
          <div><span>Grant (house default)</span><b>30 minutes</b></div>
          <div><span>Pets per grant</span><b>1</b></div>
        </div>
        <p className="muted small" style={{ marginBottom: 0, marginTop: 12 }}>Admins have no standing access to pets or medical records at all. The only way in is break-glass: one pet, a written reason, four hours at most, read-only — and the grant plus every read are audited. A count that quietly climbs here is a question worth asking, which is exactly why it sits on this page. The full trail is in Settings → Audit log.</p>
        <h3>Break-glass log</h3>
        {data.breakGlassLog.length === 0 ? <Empty text="No break-glass access on record." /> :
          <Table head={["When", "Who", "What", "Pet", "Reason"]}>
            {data.breakGlassLog.slice(0, 10).map((a) => <tr key={a.id}>
              <td className="small" style={{ whiteSpace: "nowrap" }}>{fmtDate(a.at)}</td><td className="small">{a.actor}</td>
              <td><Pill tone="red">{a.action.replace("break_glass.", "")}</Pill></td><td className="small"><b>{a.target}</b></td>
              <td className="small">{a.reason ?? "—"}</td></tr>)}
          </Table>}
      </Card>
    </Grid>

    <Grid cols={2}>
      <Card title="Retention policy — not yet enforced by a job" accent="#1FA8A0">
        <Notice tone="amber"><b>Intended policy, not a running purge.</b> No job consumes these rows yet, so there&apos;s no edit here — an edit that purges nothing would be worse than no box. Scheduled account deletion is real and separate; this table is the promise to check the privacy policy against, and the job is still owed.</Notice>
        <Table head={["Data", "Kept for", "Then what"]}>
          {data.retention.map((r) => <tr key={r.data}><td><b>{r.data}</b></td><td>{r.keep}</td><td className="muted">{r.action}</td></tr>)}
        </Table>
        <p className="muted small" style={{ marginBottom: 0 }}>Changing one is a schema and policy change, not a toggle — and until a job reads them, don&apos;t describe any of these periods to owners as already happening.</p>
      </Card>

      <Card title="Sub-processor register" accent="#F07D1A">
        <Table head={["Processor", "Purpose", "Region", "DPA"]}>
          {data.subprocessors.map((s) => <tr key={s.name}>
            <td><b>{s.name}</b></td><td>{s.purpose}</td>
            <td><Pill tone="teal">{s.region}</Pill></td>
            <td className="small">{s.dpa}</td>
          </tr>)}
        </Table>
        <p className="muted small" style={{ marginBottom: 0 }}>Honest status, not launch copy: several DPAs are still pending because the accounts don&apos;t exist yet. Nothing here should be described to users as in place until the account and the DPA both are.</p>
      </Card>
    </Grid>
  </Page>;
}
