"use client";
// The three queues a person actually works: safety cases, appeals and
// scheduled deletions. Owner controls come first in the product, so what
// lands here is what needs someone at PawCare — and the case type decides
// what this screen is even willing to draw.
import Link from "next/link";
import { useState } from "react";
import { invalidate, qk, useQuery } from "@/lib/cache";
import {
  CASE_TYPE_BLURB, CASE_TYPE_LABEL, OUTCOMES, SCOPE_LABEL, STATUS_LABEL,
  outcomeLabel, reasonLabel,
} from "@/lib/moderation";
import { isDemoMode, repo } from "@/lib/repository";
import type {
  Appeal, DeletionRequest, RestrictionScope, SafetyCase, SafetyOutcome,
  SafetySeverity, SafetyStatus,
} from "@/lib/types";
import { AccountStateModal, ImpactPreview, ScheduleDeletionModal, StatusPill } from "./moderation";
import { Card, Empty, Loading, Modal, Notice, Pill, ReasonButton, Tabs, fmtDate, toast } from "./ui";

const SEV_TONE: Record<string, string> = { critical: "red", high: "red", medium: "amber", low: "teal" };
const OPEN: SafetyStatus[] = ["new", "acknowledged", "in_review", "escalated"];
const pretty = (s: string) => s.replaceAll("_", " ");

export function DemoNotice({ what }: { what: string }) {
  if (!isDemoMode()) return null;
  return <Notice tone="amber"><b>Sample {what}.</b> Demo mode, example addresses, nothing real.
    Live mode reads the same views and will mostly show honest empty states until 0007–0010 are
    applied and real people arrive.</Notice>;
}

function Evidence({ data }: { data: Record<string, unknown> }) {
  const rows = Object.entries(data);
  if (!rows.length) return null;
  return <div className="row" style={{ gap: 4, marginTop: 6 }}>
    {rows.map(([k, v]) => <Pill key={k} tone="neutral">
      {pretty(k)}: {Array.isArray(v) ? v.map((x) => pretty(String(x))).join(", ") : String(v)}</Pill>)}
  </div>;
}

export function SafetyQueueView() {
  const { data, error } = useQuery(qk("safety"), () => repo().safetyQueue());
  const [filter, setFilter] = useState<"open" | "all" | SafetyCase["caseType"]>("open");
  const [openId, setOpenId] = useState<string | null>(null);
  if (!data) return <Card title="Safety queue"><Loading error={error} /></Card>;

  const cases = data.cases.filter((c) =>
    filter === "all" ? true : filter === "open" ? OPEN.includes(c.status) : c.caseType === filter);
  const count = (t: string) => data.cases.filter((c) => c.caseType === t && OPEN.includes(c.status)).length;

  return <>
    <DemoNotice what="safety cases" />
    <Notice tone="teal">
      <b>Owner controls come first, and they work without waiting for us</b> — block a finder sender,
      pause or rotate the QR, end a sitter link, remove a household member. This queue is for what
      still needs a person. System signals are anomalies, never accusations, and nothing the system
      raises ever changes an account on its own.
    </Notice>
    <Tabs value={filter} onChange={setFilter} tabs={[
      { key: "open" as const, label: `Open (${data.cases.filter((c) => OPEN.includes(c.status)).length})` },
      { key: "link_message" as const, label: `Link / message (${count("link_message")})` },
      { key: "account" as const, label: `Account (${count("account")})` },
      { key: "household" as const, label: `Household (${count("household")})` },
      { key: "system_signal" as const, label: `System signals (${count("system_signal")})` },
      { key: "all" as const, label: "Everything" },
    ]} />
    {filter !== "open" && filter !== "all" && <p className="muted small">{CASE_TYPE_BLURB[filter]}</p>}
    <Card title={`Cases (${cases.length})`} accent="#D64545">
      {cases.length === 0
        ? <Empty text="Nothing here. A quiet queue is the goal, not a sign the queue is broken — owners can block, pause and rotate without us." />
        : cases.map((c) => <CaseRow key={c.id} c={c} admins={data.admins} meId={data.meId}
            open={openId === c.id} onToggle={() => setOpenId(openId === c.id ? null : c.id)} />)}
    </Card>
  </>;
}

function CaseRow({ c, admins, meId, open, onToggle }: {
  c: SafetyCase; admins: { id: string; name: string; email: string }[];
  meId: string | null; open: boolean; onToggle: () => void;
}) {
  const [modal, setModal] = useState<null | "state" | "delete" | "resolve">(null);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const assignee = admins.find((a) => a.id === c.assigneeAdminId);
  const resolved = Boolean(c.resolvedAt);

  const act = async (run: () => Promise<void>) => {
    setBusy(true); setErr("");
    try { await run(); invalidate("safety"); invalidate("audit"); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  return <div style={{ borderBottom: "1px solid #F6EFE3", padding: "14px 0" }}>
    <div className="row" style={{ alignItems: "flex-start" }}>
      <span className="sev" style={{ background: c.severity === "critical" || c.severity === "high" ? "#D64545" : c.severity === "medium" ? "#D9930D" : "#1FA8A0", minHeight: 44 }} />
      <div style={{ flex: 1, minWidth: 260 }}>
        <div className="row">
          <b>{CASE_TYPE_LABEL[c.caseType]}</b>
          {c.isAnomaly && <Pill tone="lilac">Anomaly — not an accusation</Pill>}
          <Pill tone={SEV_TONE[c.severity]}>{c.severity}</Pill>
          <Pill tone={resolved ? "green" : c.status === "escalated" ? "red" : "amber"}>{pretty(c.status)}</Pill>
          <span className="muted small">{fmtDate(c.createdAt)} · from {pretty(c.source)} · {pretty(c.targetType)}</span>
          {c.petName && <Pill tone="orange">{c.petSpecies === "dog" ? "🐶" : "🐱"} {c.petName}</Pill>}
        </div>
        <p className="small" style={{ margin: "6px 0 0" }}>{c.detail}</p>
        <Evidence data={c.evidence} />
        <p className="muted small" style={{ margin: "6px 0 0" }}>
          {c.caseType === "link_message"
            ? <>Attached account (usually the person being targeted): </>
            : <>Subject: </>}
          {c.subjectUserId
            ? <Link href={`/users/${c.subjectUserId}`} style={{ fontWeight: 700, color: "#B85E08" }}>
                {c.subjectName || c.subjectEmail || c.subjectUserId}</Link>
            : "no account attached"}
          {c.subjectEmail && c.subjectName ? ` · ${c.subjectEmail}` : ""}
          {c.subjectStatus && <> · <StatusPill status={c.subjectStatus} /></>}
          {c.reporterEmail && <> · reported by {c.reporterEmail}</>}
          {c.subjectHash && <> · sender hash <code>{c.subjectHash}…</code></>}
          {" · "}{assignee ? `with ${assignee.name}` : c.assigneeAdminId ? `with ${c.assigneeAdminId.slice(0, 8)}` : "unassigned"}
        </p>
        {resolved && <Notice tone="teal">
          <b>{outcomeLabel(c.outcome)}.</b> {c.outcomeNote}
          <span className="muted small"> Resolved {fmtDate(c.resolvedAt)}.</span></Notice>}
      </div>
      <button className="btn small" onClick={onToggle}>{open ? "Close" : resolved ? "Details" : "Work this case"}</button>
    </div>

    {open && !resolved && <div style={{ margin: "12px 0 4px 22px" }}>
      {err && <Notice tone="red">{err}</Notice>}
      {c.caseType === "link_message" && <Notice tone="amber">
        <b>There&apos;s no delete button on a link or message case, on purpose.</b> The account attached
        to a QR-spam report is usually the victim, and the database refuses it too (PC015). Block the
        sender, pause or rotate the tag, and look after the owner. If a real account needs action,
        that&apos;s an account case of its own.
      </Notice>}
      {c.isAnomaly && <p className="muted small">
        A tripwire fired; nobody has been accused of anything. Forty scans of one tag is scraping, and
        it&apos;s also exactly what a lost dog looks like. Look, then decide.</p>}

      <div className="row" style={{ alignItems: "flex-end", gap: 12 }}>
        <div className="field" style={{ margin: 0 }}><label>Status</label>
          <select value={c.status} disabled={busy} style={{ width: "auto" }}
            onChange={(e) => void act(() => repo().updateSafetyCase(c.id, { status: e.target.value as SafetyStatus }))}>
            {OPEN.map((s) => <option key={s} value={s}>{pretty(s)}</option>)}
          </select></div>
        <div className="field" style={{ margin: 0 }}><label>Severity</label>
          <select value={c.severity} disabled={busy} style={{ width: "auto" }}
            onChange={(e) => void act(() => repo().updateSafetyCase(c.id, { severity: e.target.value as SafetySeverity }))}>
            {["low", "medium", "high", "critical"].map((s) => <option key={s} value={s}>{s}</option>)}
          </select></div>
        <div className="field" style={{ margin: 0 }}><label>Who&apos;s on it</label>
          <select value={c.assigneeAdminId ?? ""} disabled={busy} style={{ width: "auto" }}
            onChange={(e) => void act(() => repo().updateSafetyCase(c.id,
              e.target.value ? { assigneeAdminId: e.target.value } : { clearAssignee: true }))}>
            <option value="">Unassigned</option>
            {meId && !admins.some((a) => a.id === meId) && <option value={meId}>Me</option>}
            {admins.map((a) => <option key={a.id} value={a.id}>{a.name}{a.id === meId ? " (me)" : ""}</option>)}
          </select></div>
        {admins.length <= 1 && <span className="muted small">
          Only admins you can read appear here — the allowlist is settings information.</span>}
      </div>

      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn small primary" onClick={() => setModal("resolve")}>Resolve with an outcome</button>
        {c.subjectUserId && <Link className="btn small" href={`/users/${c.subjectUserId}`}>
          {c.caseType === "link_message" ? "Open the attached account" : "Open the account"}</Link>}
        {/* Enforcement belongs to account and household cases. Not to a
            victim's spam report, and not straight off an anomaly either —
            a tripwire is a reason to look, and the account screen is there
            once a person has. */}
        {c.subjectUserId && ["account", "household"].includes(c.caseType) &&
          <button className="btn small" onClick={() => setModal("state")}>Change account state</button>}
        {c.canDeleteSubject && c.subjectUserId && ["account", "household"].includes(c.caseType) &&
          <button className="btn small danger" onClick={() => setModal("delete")}>Schedule deletion…</button>}
      </div>
      <p className="muted small">
        Moving a case and closing one are separate calls in the database, because closing demands an
        outcome. A status dropdown that quietly closes things is how queues become fiction.
      </p>
    </div>}

    {modal === "resolve" && <ResolveModal c={c} onClose={() => setModal(null)} />}
    {modal === "state" && c.subjectUserId && <AccountStateModal userId={c.subjectUserId}
      name={c.subjectName || c.subjectEmail || "this account"} current={c.subjectStatus ?? "active"}
      onClose={() => setModal(null)} />}
    {modal === "delete" && c.subjectUserId && c.canDeleteSubject && <ScheduleDeletionModal
      userId={c.subjectUserId} name={c.subjectName || c.subjectEmail || "this account"}
      email={c.subjectEmail ?? ""} safetyCaseId={c.id} onClose={() => setModal(null)} />}
  </div>;
}

function ResolveModal({ c, onClose }: { c: SafetyCase; onClose: () => void }) {
  const [kind, setKind] = useState<"fine" | "acted">("fine");
  const [outcome, setOutcome] = useState<SafetyOutcome>("sender_blocked");
  const [note, setNote] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  return <Modal title="Resolve this case" onClose={onClose}>
    <p className="small" style={{ marginTop: 0 }}>{c.detail}</p>
    <div className="field"><label>Which of these happened?</label>
      <div className="row">
        <button className={`btn small${kind === "fine" ? " primary" : ""}`} onClick={() => setKind("fine")}>
          I looked — it&apos;s fine</button>
        <button className={`btn small${kind === "acted" ? " primary" : ""}`} onClick={() => setKind("acted")}>
          I&apos;ve acted</button>
      </div>
      <div className="muted small" style={{ marginTop: 6 }}>
        Different facts, so the database won&apos;t let one masquerade as the other.
      </div>
    </div>
    {kind === "acted" && <div className="field"><label>What you did</label>
      <select value={outcome} onChange={(e) => setOutcome(e.target.value as SafetyOutcome)}>
        {OUTCOMES.map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}
      </select>
      <div className="muted small" style={{ marginTop: 4 }}>
        This records the outcome; it doesn&apos;t perform it. Restrict or suspend the account from the
        case first, then come back and say so here.
      </div>
    </div>}
    <div className="field"><label>What you found (required)</label>
      <textarea rows={3} autoFocus value={note} onChange={(e) => setNote(e.target.value)}
        placeholder="Enough for the next person to understand the decision without re-doing the work." /></div>
    {err && <Notice tone="red">{err}</Notice>}
    <div className="row">
      <button className="btn primary" disabled={busy || note.trim().length < 5} onClick={async () => {
        setBusy(true); setErr("");
        try {
          await repo().resolveSafetyCase(c.id, kind === "fine" ? "no_violation" : outcome, note.trim());
          invalidate("safety"); invalidate("audit");
          toast("Case resolved", kind === "fine" ? "Looked, and it's fine — that's a finding too." : outcomeLabel(outcome));
          onClose();
        } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
      }}>{busy ? "Working…" : "Resolve"}</button>
      <button className="btn" onClick={onClose}>Cancel</button>
    </div>
  </Modal>;
}

// ---------------------------------------------------------------------------
export function AppealsView() {
  const { data, error } = useQuery(qk("appeals"), () => repo().appeals());
  const { data: cfg } = useQuery(qk("moderation-config"), () => repo().moderationConfig());
  const [show, setShow] = useState<"pending" | "all">("pending");
  const [deciding, setDeciding] = useState<Appeal | null>(null);
  if (!data) return <Card title="Appeals"><Loading error={error} /></Card>;
  const pending = data.filter((a) => a.status === "pending");
  const overdue = pending.filter((a) => a.isOverdue);
  const rows = show === "pending" ? pending : data;

  return <>
    <DemoNotice what="appeals" />
    {overdue.length > 0 && <Notice tone="red">
      <b>{overdue.length} appeal{overdue.length === 1 ? " is" : "s are"} past the
      {cfg ? ` ${cfg.appealDecisionWorkingDays}-working-day` : ""} promise.</b> Someone is waiting
      in read-only while we sit on this. Decide those first — the records staying open doesn&apos;t
      make the wait fine.</Notice>}
    <p className="muted small">
      Six months to appeal{cfg ? ` (${cfg.appealWindowMonths} in config)` : ""}, five working days for
      us to decide{cfg ? ` (${cfg.appealDecisionWorkingDays})` : ""}. Appealing is the one write a
      suspended person must keep, so it&apos;s an RPC rather than a table policy.
    </p>
    <Tabs value={show} onChange={setShow} tabs={[
      { key: "pending" as const, label: `Waiting (${pending.length})` },
      { key: "all" as const, label: `Everything (${data.length})` }]} />
    <Card title="Appeals" accent="#8B7CF6">
      {rows.length === 0 ? <Empty text="No appeals waiting. Either we're getting the decisions right, or nobody's been restricted yet." />
        : rows.map((a) => <div key={a.id} style={{
            borderBottom: "1px solid #F6EFE3", padding: "14px 0",
            ...(a.isOverdue ? { background: "#FFF3F2", borderRadius: 12, padding: "14px 12px" } : {}) }}>
          <div className="row">
            <Link href={`/users/${a.userId}`} style={{ fontWeight: 800, color: "#B85E08" }}>{a.displayName || a.userEmail}</Link>
            <span className="muted small">{a.userEmail}</span>
            <StatusPill status={a.currentStatus} scope={a.currentScope} until={a.currentUntil} />
            {a.status === "pending"
              ? <Pill tone={a.isOverdue ? "red" : "amber"}>
                  {a.isOverdue ? `Overdue — was due ${fmtDate(a.decisionDueAt)}` : `Decide by ${fmtDate(a.decisionDueAt)}`}</Pill>
              : <Pill tone={a.outcome === "upheld" ? "neutral" : "green"}>{a.outcome} · {fmtDate(a.decidedAt)}</Pill>}
          </div>
          <p className="muted small" style={{ margin: "6px 0 0" }}>
            Appealing {STATUS_LABEL[(a.snapshot.account_status as Appeal["currentStatus"]) ?? a.currentStatus] ?? "a decision"}
            {" "}for {reasonLabel(a.snapshot.reason_code as string)} · submitted {fmtDate(a.submittedAt)}
            {a.snapshot.account_status !== a.currentStatus && " · the state has changed since they wrote"}
          </p>
          <p className="small" style={{ margin: "8px 0", whiteSpace: "pre-wrap" }}>“{a.message}”</p>
          {a.decisionReasons && <Notice tone="lilac"><b>What we told them:</b> {a.decisionReasons}</Notice>}
          {a.status === "pending" && <button className="btn small primary" onClick={() => setDeciding(a)}>
            Decide this appeal</button>}
        </div>)}
    </Card>
    {deciding && <DecideModal a={deciding} onClose={() => setDeciding(null)} />}
  </>;
}

function DecideModal({ a, onClose }: { a: Appeal; onClose: () => void }) {
  const [outcome, setOutcome] = useState<"upheld" | "overturned" | "reduced">("overturned");
  const [reasons, setReasons] = useState("");
  const [scope, setScope] = useState<RestrictionScope>("links");
  const [until, setUntil] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [retry, setRetry] = useState(false);
  // Only genuinely lesser states get drawn. Shortening a suspension counts;
  // relabelling one doesn't, and SQL checks the same ranking.
  const lesser: ("active" | "restricted" | "suspended")[] =
    a.currentStatus === "terminated" ? ["active", "restricted", "suspended"]
    : a.currentStatus === "suspended" ? ["active", "restricted", "suspended"]
    : a.currentStatus === "secured" ? ["active", "restricted"]
    : ["active"];
  const [newStatus, setNewStatus] = useState<"active" | "restricted" | "suspended">(lesser[0]);
  const shortening = outcome === "reduced" && newStatus === "suspended" && a.currentStatus === "suspended";
  const untilOk = !shortening || (Boolean(until)
    && `${until}T23:59:59Z` > new Date().toISOString()
    && (!a.currentUntil || `${until}T23:59:59Z` < a.currentUntil));

  return <Modal title={`Decide ${a.displayName || a.userEmail}'s appeal`} onClose={onClose} wide>
    <p className="small" style={{ marginTop: 0 }}>“{a.message}”</p>
    <p className="muted small">Now <StatusPill status={a.currentStatus} scope={a.currentScope} until={a.currentUntil} />
      {a.isOverdue && <b style={{ color: "var(--red)" }}> · already past the deadline ({fmtDate(a.decisionDueAt)})</b>}</p>
    <div className="field"><label>Decision</label>
      <div className="row">
        {([["overturned", "Overturned — they were right"], ["reduced", "Reduced — lesser state"],
           ["upheld", "Upheld — the decision stands"]] as const).map(([k, label]) => (
          <button key={k} className={`btn small${outcome === k ? " primary" : ""}`} onClick={() => setOutcome(k)}>{label}</button>))}
      </div>
    </div>
    {outcome === "reduced" && <>
      <div className="field"><label>The lesser state</label>
        <div className="row">{lesser.map((s) => (
          <button key={s} className={`btn small${newStatus === s ? " primary" : ""}`} onClick={() => setNewStatus(s)}>
            {s === "suspended" && a.currentStatus === "suspended" ? "Suspended, but shorter" : STATUS_LABEL[s]}</button>))}</div>
        <div className="muted small" style={{ marginTop: 6 }}>
          Only states that are actually lesser than {STATUS_LABEL[a.currentStatus].toLowerCase()} appear here.
        </div>
      </div>
      {newStatus === "restricted" && <div className="field"><label>What stays paused</label>
        <div className="row">{(Object.keys(SCOPE_LABEL) as RestrictionScope[]).map((s) => (
          <button key={s} className={`btn small${scope === s ? " primary" : ""}`} onClick={() => setScope(s)}>{SCOPE_LABEL[s]}</button>))}</div>
      </div>}
      {newStatus !== "active" && <div className="field">
        <label>{shortening ? "New end date (required, and earlier than the current one)" : "End date (optional)"}</label>
        <input type="date" value={until} style={{ width: "auto" }} onChange={(e) => setUntil(e.target.value)} />
        {shortening && a.currentUntil && <div className="muted small" style={{ marginTop: 4 }}>
          Currently {fmtDate(a.currentUntil)}. A later date isn&apos;t a reduction, whatever we call it.</div>}
        {!untilOk && until && <div className="err">That date doesn&apos;t shorten anything.</div>}
      </div>}
    </>}
    <div className="field"><label>Reasons — {a.displayName || "they"} will read these</label>
      <textarea rows={4} autoFocus value={reasons} onChange={(e) => setReasons(e.target.value)}
        placeholder={outcome === "upheld"
          ? "What we checked, what the records show, and what would change the answer. “Violated our policies” isn't a reason."
          : "What we got wrong or what changed, plainly. An apology costs nothing here."} />
      <div className="muted small" style={{ marginTop: 4 }}>
        Reasons either way, and one email carries the whole outcome. Upheld without reasons is just silence with a stamp on it.
      </div>
    </div>
    {err && <Notice tone="red">{err}</Notice>}
    <div className="row">
      <button className="btn primary" disabled={busy || retry || reasons.trim().length < 5 || !untilOk} onClick={async () => {
        setBusy(true); setErr("");
        try {
          const revoke = await repo().decideAppeal({ appealId: a.id, userId: a.userId, outcome, reasons: reasons.trim(),
            newStatus: outcome === "reduced" ? newStatus : null,
            restrictionScope: outcome === "reduced" && newStatus === "restricted" ? scope : null,
            until: outcome === "reduced" && newStatus !== "active" && until ? `${until}T23:59:59Z` : null });
          ["appeals", "users", "user|", "audit", "deletions"].forEach(invalidate);
          if (revoke.state === "failed" || revoke.state === "not_deployed") {
            setErr(`The decision landed, so don't decide it again. ${revoke.detail}`);
            setRetry(true); return;
          }
          toast("Appeal decided", `${outcome} · the reasons are on their way by email.${revoke.state === "done" ? " Devices signed out." : ""}`);
          onClose();
        } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
      }}>{busy ? "Working…" : `Decide: ${outcome}`}</button>
      {retry && <button className="btn" disabled={busy} onClick={async () => {
          setBusy(true); const r = await repo().revokeSessions(a.userId); setBusy(false);
          if (r.state === "done") { toast("Devices signed out", "Revoking twice revokes zero, so the retry was safe."); onClose(); } else setErr(r.detail);
        }}>Retry signing devices out</button>}
      <button className="btn" onClick={onClose}>{retry ? "Close" : "Cancel"}</button>
    </div>
  </Modal>;
}

// ---------------------------------------------------------------------------
export function DeletionsView() {
  const { data, error } = useQuery(qk("deletions"), () => repo().deletionRequests());
  const [show, setShow] = useState<"pending" | "all">("pending");
  const [openId, setOpenId] = useState<string | null>(null);
  if (!data) return <Card title="Scheduled deletions"><Loading error={error} /></Card>;
  const pending = data.filter((d) => ["scheduled", "export_window"].includes(d.status));
  const rows = show === "pending" ? pending : data;

  return <>
    <DemoNotice what="deletions" />
    <Notice tone="teal">
      <b>Nothing here is instant.</b> Family get the transfer offer first, members keep an export
      window, and an accepted offer doesn&apos;t move the pet until deletion is prepared — so
      cancelling gives the pet back by never having taken it. Hard deletion is an Edge Function job
      that empties storage before the auth user goes last.
    </Notice>
    <Tabs value={show} onChange={setShow} tabs={[
      { key: "pending" as const, label: `Pending (${pending.length})` },
      { key: "all" as const, label: `Everything (${data.length})` }]} />
    <Card title="Scheduled deletions" accent="#D64545">
      {rows.length === 0 ? <Empty text="No deletions scheduled. When one is, it'll sit here with its dates and transfer offers until the window closes." />
        : rows.map((d) => <DeletionRow key={d.id} d={d} open={openId === d.id}
            onToggle={() => setOpenId(openId === d.id ? null : d.id)} />)}
    </Card>
  </>;
}

function DeletionRow({ d, open, onToggle }: { d: DeletionRequest; open: boolean; onToggle: () => void }) {
  const pending = ["scheduled", "export_window"].includes(d.status);
  const days = Math.ceil((Date.parse(d.scheduledFor) - Date.now()) / 86400000);
  return <div style={{ borderBottom: "1px solid #F6EFE3", padding: "14px 0" }}>
    <div className="row">
      {d.displayName
        ? <Link href={`/users/${d.subjectUserId}`} style={{ fontWeight: 800, color: "#B85E08" }}>{d.displayName}</Link>
        : <b>{d.userEmail ?? "Account already gone"}</b>}
      <span className="muted small">{d.userEmail}</span>
      <Pill tone={d.status === "completed" ? "neutral" : d.status === "cancelled" ? "green" : "amber"}>{pretty(d.status)}</Pill>
      <Pill tone="lilac">{d.requestedBy === "self" ? "They asked" : d.requestedBy === "admin" ? "Admin" : "Termination"}</Pill>
      <span className="muted small">{reasonLabel(d.reasonCode)}</span>
      {d.accountStatus && <StatusPill status={d.accountStatus} />}
    </div>
    <p className="small" style={{ margin: "8px 0 0" }}>
      {pending
        ? <><b>{days > 0 ? `In ${days} day${days === 1 ? "" : "s"}` : "Due now"} — {fmtDate(d.scheduledFor)}.</b>{" "}
            Export stays open until {fmtDate(d.exportUntil)}.
            {d.hardDeleteBy && <> Hard deletion by {fmtDate(d.hardDeleteBy)}, inside GDPR&apos;s month.</>}</>
        : d.status === "completed" ? <>Completed {fmtDate(d.completedAt)}. The request is scrubbed; this row is the record that it happened.</>
        : <>Cancelled {fmtDate(d.cancelledAt)}. The account wasn&apos;t reinstated automatically — that&apos;s a separate decision.</>}
      {" "}<span className="muted">Requested {fmtDate(d.requestedAt)}.</span>
    </p>
    {d.lastError && <Notice tone="red"><b>The deletion job failed {d.attempts} time(s):</b> {d.lastError}
      {" "}Preparation is idempotent, so the next run can try again. The auth user is never deleted with storage still full.</Notice>}
    {d.offers.length > 0 && <div className="row" style={{ marginTop: 8 }}>
      {d.offers.map((o) => <Pill key={o.id} tone={o.status === "accepted" ? "green" : o.status === "offered" ? "amber" : "neutral"}>
        {o.petName ?? "Pet"} → {o.toEmail ?? o.toUserId.slice(0, 8)} · {o.status}
        {o.status === "offered" ? ` until ${fmtDate(o.expiresAt)}` : ""}</Pill>)}
    </div>}
    <div className="row" style={{ marginTop: 10 }}>
      <button className="btn small" onClick={onToggle}>{open ? "Hide the impact" : "Impact snapshot"}</button>
      {pending && !d.claimedAt && <ReasonButton label="Cancel this deletion" title="Cancel the scheduled deletion?"
        onConfirm={async (reason) => {
          const ok = await repo().cancelDeletion(d.id, reason);
          if (!ok) throw new Error("It couldn't be cancelled — it may already be claimed by the deletion job.");
          invalidate("deletions"); invalidate("audit");
          toast("Deletion cancelled", "The account stays as it is. Reinstating it is a separate decision.");
        }} />}
      {pending && d.claimedAt && <span className="muted small">Claimed by the deletion job {fmtDate(d.claimedAt)} — too late to cancel from here.</span>}
    </div>
    {open && <div style={{ marginTop: 14 }}>
      {d.note && <p className="small"><b>Internal note:</b> {d.note}</p>}
      {d.impact ? <ImpactPreview impact={d.impact} />
        : <Empty text="No impact snapshot on this row — completed requests are scrubbed on purpose." />}
      {Object.keys(d.transferChoices).length > 0 && <p className="muted small">
        Recorded choices: {Object.entries(d.transferChoices).map(([k, v]) =>
          `${d.impact?.pets.find((p) => p.petId === k)?.name ?? k.slice(0, 8)}: ${v}`).join(" · ")}
      </p>}
    </div>}
  </div>;
}
