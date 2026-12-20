"use client";
// The two forms that change a person's standing: scoped state changes and
// scheduled deletion. Both keep the internal note and the user-facing facts
// in separate, clearly labelled boxes, because a reason code can't say "the
// QR page changed eleven times between 12 and 18 December" and an internal
// note should never end up in an email.
import { useEffect, useState } from "react";
import { invalidate, qk, useQuery } from "@/lib/cache";
import {
  FACTS_MAX, FACTS_MIN, REASONS, SCOPE_LABEL, STATUS_BLURB, STATUS_LABEL, STATUS_TONE,
  reasonLabel, statePreview,
} from "@/lib/moderation";
import { repo } from "@/lib/repository";
import type {
  AccountStatus, AccountStatusResult, DeletionImpact, DeletionRequest,
  ReasonCode, RestrictionScope,
} from "@/lib/types";
import { Empty, Loading, Modal, Notice, Pill, Table, fmtDate, toast } from "./ui";

export const STATUSES: AccountStatus[] = ["active", "secured", "restricted", "suspended", "terminated"];
export function StatusPill({ status, scope, until }: {
  status: AccountStatus; scope?: RestrictionScope | null; until?: string | null;
}) {
  return <span className="row" style={{ gap: 4, display: "inline-flex" }}>
    <Pill tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Pill>
    {scope && <Pill tone="amber">{SCOPE_LABEL[scope]}</Pill>}
    {until && <span className="muted small">until {fmtDate(until)}</span>}
    {status === "suspended" && !until && <span className="muted small">open-ended</span>}
  </span>;
}

/** Internal reasoning and the words a person reads, never in one box. */
export function NoteAndFacts({ note, setNote, facts, setFacts, factsRequired, name }: {
  note: string; setNote: (v: string) => void; facts: string; setFacts: (v: string) => void;
  factsRequired: boolean; name: string;
}) {
  return <>
    <div className="field">
      <label>What we&apos;ll tell {name} — the facts{factsRequired ? " (required)" : " (optional)"}</label>
      <textarea rows={3} value={facts} maxLength={FACTS_MAX} onChange={(e) => setFacts(e.target.value)}
        placeholder="Observable facts with dates, in words they can check: “The QR page for Milo changed eleven times between 12 and 18 December, and three finder messages asked for money.” No “you committed fraud”, no internal reasoning." />
      <div className="muted small" style={{ marginTop: 4 }}>
        This goes in the email to {name} as the facts relied on, and nowhere else — it isn&apos;t stored
        on their account or in the audit row. Write it for them, not for a colleague, at least a real
        sentence (20 characters) and no more than 2,000.
        {!factsRequired && <> Leave it empty and the email carries the standard wording instead.</>}
      </div>
    </div>
    <div className="field">
      <label>Internal note — colleagues only (required)</label>
      <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)}
        placeholder="Why you're doing this, what you checked, what would change your mind. This never reaches the app or an email." />
      <div className="muted small" style={{ marginTop: 4 }}>
        Trust readers only, and the client has no column privilege on it at all. Still write it as if it could be read back one day.
      </div>
    </div>
  </>;
}

function Actions({ label, danger, disabled, busy, onSubmit, onClose, err }: {
  label: string; danger?: boolean; disabled?: boolean; busy: boolean;
  onSubmit: () => void; onClose: () => void; err: string;
}) {
  return <>
    {err && <Notice tone="red"><b>That didn&apos;t go through.</b> {err}</Notice>}
    <div className="row" style={{ marginTop: 14 }}>
      <button className="btn primary" disabled={busy || disabled} onClick={onSubmit}
        style={danger ? { background: "var(--red)", borderColor: "var(--red)" } : undefined}>
        {busy ? "Working…" : label}</button>
      <button className="btn" onClick={onClose}>Cancel</button>
    </div>
  </>;
}

type Duration = "review" | "default" | "custom" | "open";

export function AccountStateModal({ userId, name, current, onClose, onDone }: {
  userId: string; name: string; current: AccountStatus; onClose: () => void; onDone?: () => void;
}) {
  const { data: cfg } = useQuery(qk("moderation-config"), () => repo().moderationConfig());
  const [status, setStatus] = useState<AccountStatus>(current === "active" ? "restricted" : "active");
  const [reason, setReason] = useState<ReasonCode>("terms_breach");
  const [scope, setScope] = useState<RestrictionScope>("links");
  const [duration, setDuration] = useState<Duration>("default");
  const [customDays, setCustomDays] = useState(14);
  const [until, setUntil] = useState("");
  const [note, setNote] = useState(""); const [facts, setFacts] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const [result, setResult] = useState<AccountStatusResult | null>(null);
  const [revoke, setRevoke] = useState<AccountStatusResult["sessionRevoke"] | null>(null);

  // Secured is for compromise, and SQL refuses the rest. Don't offer a
  // combination the database will bounce.
  useEffect(() => {
    if (status === "secured" && !["suspected_compromise", "security_attack"].includes(reason))
      setReason("suspected_compromise");
    if (status === "active" && reason === "terms_breach") setReason("mistake_reversed");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  if (!cfg) return <Modal title={`Account state — ${name}`} onClose={onClose}><Loading /></Modal>;

  if (result) return <Modal title={`${name} is now ${STATUS_LABEL[result.status].toLowerCase()}`} onClose={onClose} wide>
    <Notice tone={result.sessionRevoke.state === "not_deployed" || result.sessionRevoke.state === "failed" ? "red" : "teal"}>
      <b>{STATUS_BLURB[result.status]}</b>
      {result.statusUntil && <> It lifts itself on {fmtDate(result.statusUntil)}.</>}
      {result.status === "suspended" && !result.statusUntil && <> No end date — it won&apos;t lift until a person lifts it.</>}
      <br />{result.emailQueued ? "The notice is queued in the email outbox, in the same transaction as the change." : "No notice was needed for this change."}
      {result.auditId && <> Audit row <code className="small">{result.auditId}</code>.</>}
    </Notice>
    {result.requiresSessionRevoke && <Notice tone={(revoke ?? result.sessionRevoke).state === "done" ? "teal" : "red"}>
      <b>Devices:</b> {(revoke ?? result.sessionRevoke).detail}
      {(revoke ?? result.sessionRevoke).state !== "done" && <div className="row" style={{ marginTop: 8 }}>
        <button className="btn small" disabled={busy} onClick={async () => {
          setBusy(true); setRevoke(await repo().revokeSessions(userId)); setBusy(false); invalidate("audit");
        }}>{busy ? "Retrying…" : "Retry signing devices out"}</button>
        <span className="muted small">Safe to retry — revoking twice revokes zero.</span></div>}
    </Notice>}
    {facts.trim() && result.factsDelivered && <p className="small muted">
      The facts you wrote are queued with the notice{repo().mode === "demo" ? " (demo — no email leaves the building)" : ""},
      in place of the standard wording for the reason code. The internal note stayed internal.</p>}
    <div className="row"><button className="btn primary" onClick={onClose}>Done</button></div>
  </Modal>;

  const preview = statePreview(status, status === "restricted" ? scope : null, cfg);
  const factsRequired = status !== "active";
  const reasons = status === "secured"
    ? REASONS.filter((r) => ["suspected_compromise", "security_attack"].includes(r.code)) : REASONS;
  const dated = status === "suspended" || status === "restricted";
  // 20 is the templates' own floor, and SQL enforces it too: thinner facts
  // would queue mail that can't send. Optional still means optional — empty
  // is fine, half a sentence isn't.
  const factsOk = factsRequired ? facts.trim().length >= FACTS_MIN
    : facts.trim().length === 0 || facts.trim().length >= FACTS_MIN;
  const valid = note.trim().length >= 5 && factsOk
    && (status !== current || status === "suspended");

  const submit = async () => {
    setBusy(true); setErr("");
    try {
      const r = await repo().setAccountStatus({
        userId, status, reasonCode: reason, note: note.trim(),
        userFacingFacts: facts.trim() || undefined,
        restrictionScope: status === "restricted" ? scope : null,
        durationDays: !dated || until ? null
          : duration === "review" ? cfg.suspensionReviewDays
          : duration === "custom" ? customDays : null,
        until: dated && until ? `${until}T23:59:59Z` : null,
        openEnded: status === "suspended" && duration === "open" && !until,
      });
      ["user|", "users", "audit", "safety", "appeals", "deletions"].forEach(invalidate);
      setResult(r); onDone?.();
      toast(`${name}: ${STATUS_LABEL[r.status]}`, "Records and export stay exactly where they are.");
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  return <Modal title={`Account state — ${name}`} onClose={onClose} wide>
    <p className="muted small" style={{ marginTop: 0 }}>
      Currently <StatusPill status={current} />. Friction is automated; this isn&apos;t. Every change
      here is your decision, with a reason code, a note and an append-only audit row.
      {!cfg.fromDatabase && " The durations below are the contract defaults — moderation_config() isn't reachable yet, because 0007 hasn't been applied live."}
    </p>
    <div className="field"><label>New state</label>
      <div className="row">{STATUSES.map((s) => (
        <button key={s} className={`btn small${status === s ? " primary" : ""}`} onClick={() => setStatus(s)}>
          {STATUS_LABEL[s]}{s === current ? " (now)" : ""}</button>))}</div>
      <div className="muted small" style={{ marginTop: 6 }}>{STATUS_BLURB[status]}</div>
    </div>

    {status === "restricted" && <div className="field"><label>What&apos;s paused</label>
      <div className="row">{(Object.keys(SCOPE_LABEL) as RestrictionScope[]).map((s) => (
        <button key={s} className={`btn small${scope === s ? " primary" : ""}`} onClick={() => setScope(s)}>{SCOPE_LABEL[s]}</button>))}</div>
    </div>}

    {dated && <div className="field"><label>How long</label>
      <div className="row">
        {status === "suspended" && <button className={`btn small${duration === "review" && !until ? " primary" : ""}`}
          onClick={() => { setDuration("review"); setUntil(""); }}>Review · {cfg.suspensionReviewDays} days</button>}
        <button className={`btn small${duration === "default" && !until ? " primary" : ""}`}
          onClick={() => { setDuration("default"); setUntil(""); }}>
          {status === "suspended"
            ? cfg.suspensionDefaultDays > 0 ? `Default · ${cfg.suspensionDefaultDays} days` : "Default · open-ended"
            : "Until someone lifts it"}</button>
        <button className={`btn small${duration === "custom" && !until ? " primary" : ""}`}
          onClick={() => { setDuration("custom"); setUntil(""); }}>A number of days</button>
        {status === "suspended" && cfg.suspensionDefaultDays > 0 &&
          <button className={`btn small${duration === "open" && !until ? " primary" : ""}`}
            onClick={() => { setDuration("open"); setUntil(""); }}>Open-ended</button>}
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        {duration === "custom" && !until && <>
          <input type="number" min={1} max={3660} value={customDays} style={{ width: 110 }}
            aria-label="Days" onChange={(e) => setCustomDays(Math.max(1, Number(e.target.value) || 1))} />
          <span className="muted small">days, then it lifts itself</span></>}
        <span className="muted small">or an end date:</span>
        <input type="date" value={until} style={{ width: "auto" }} aria-label="End date"
          onChange={(e) => setUntil(e.target.value)} />
        {until && <button className="btn small" onClick={() => setUntil("")}>Clear date</button>}
      </div>
      {status === "suspended" && duration === "open" && !until && <div className="muted small" style={{ marginTop: 6 }}>
        Open-ended means no auto-lift. The appeal route and the export stay open, but nobody&apos;s
        calendar will remind us — say in the note what would end it.</div>}
    </div>}

    <Notice tone="lilac">
      <b>What {name} keeps</b>
      <ul className="small" style={{ margin: "6px 0 0", paddingLeft: 18 }}>
        {preview.keeps.map((k) => <li key={k}>{k}</li>)}
      </ul>
      {preview.loses.length > 0 && <>
        <b style={{ display: "block", marginTop: 10 }}>What stops</b>
        <ul className="small" style={{ margin: "6px 0 0", paddingLeft: 18 }}>
          {preview.loses.map((k) => <li key={k}>{k}</li>)}
        </ul></>}
    </Notice>

    <div className="field"><label>Reason code</label>
      <select value={reason} onChange={(e) => setReason(e.target.value as ReasonCode)}>
        {reasons.map((r) => <option key={r.code} value={r.code}>{r.label} ({r.code})</option>)}
      </select>
      <div className="muted small" style={{ marginTop: 4 }}>
        Narrow on purpose, so “how many link-abuse restrictions this quarter” is a query rather than a reading exercise.
        {status === "secured" && " Secured only takes compromise or a security attack — it isn't a punishment."}
      </div>
    </div>
    <NoteAndFacts note={note} setNote={setNote} facts={facts} setFacts={setFacts}
      factsRequired={factsRequired} name={name} />
    {status === current && status !== "suspended" &&
      <p className="muted small">That&apos;s the state they&apos;re already in. Pick another, or cancel.</p>}
    <Actions label={`Set ${STATUS_LABEL[status].toLowerCase()}`} danger={["suspended", "terminated"].includes(status)}
      disabled={!valid} busy={busy} err={err} onClose={onClose} onSubmit={() => void submit()} />
  </Modal>;
}

export function ImpactPreview({ impact }: { impact: DeletionImpact }) {
  const sub = impact.subscription;
  return <>
    <div className="stat-list" style={{ marginBottom: 14 }}>
      <div><span>Pets they own</span><b>{impact.pets.length}</b></div>
      <div><span>Shared pets they&apos;ll leave</span><b>{impact.sharedPets.length}</b></div>
      <div><span>Active QR tags</span><b>{impact.activeLinks.qr}</b></div>
      <div><span>Active sitter links</span><b>{impact.activeLinks.sitter}</b></div>
      <div><span>Open safety cases</span><b>{impact.openCases}</b></div>
      <div><span>Open appeals</span><b>{impact.openAppeals}</b></div>
    </div>
    {impact.openAppeals > 0 && <Notice tone="red">
      <b>There&apos;s an undecided appeal on this account.</b> Scheduling a deletion doesn&apos;t decide
      it, and the five-working-day clock keeps running. Decide the appeal first unless you can say why not.</Notice>}
    {impact.pets.length === 0 ? <Empty text="No owned pets, so nothing needs a new home." /> :
      <Table head={["Pet", "Household", "Can be offered to", "Records", "Links"]}>
        {impact.pets.map((p) => <tr key={p.petId}>
          <td><b>{p.species === "dog" ? "🐶" : "🐱"} {p.name}</b><br /><span className="muted small">{p.status}</span></td>
          <td className="small">{p.householdMembers.length === 0 ? <span className="muted">Nobody else</span>
            : p.householdMembers.map((m) => <div key={m.userId}>{m.displayName || m.email} <Pill tone={m.role === "family" ? "lilac" : "neutral"}>{m.role}</Pill></div>)}</td>
          <td className="small">{p.transferCandidates.length
            ? p.householdMembers.filter((m) => p.transferCandidates.includes(m.userId)).map((m) => m.displayName || m.email).join(", ")
            : <span className="muted">No family member — caregivers aren&apos;t offered ownership</span>}</td>
          <td className="small">{p.records.vaccines} vaccines · {p.records.medications} meds · {p.records.doses} doses<br />
            {p.records.documents} documents · {p.records.photos} photos · {p.records.vetVisits} visits</td>
          <td className="small">{p.qrEnabled ? "QR tag live" : "No QR tag"}{p.activeSitterLinks ? ` · ${p.activeSitterLinks} sitter link(s)` : ""}</td>
        </tr>)}
      </Table>}
    <div className="kv" style={{ marginTop: 14 }}>
      <span>Subscription</span><span style={{ color: "var(--ink)", fontWeight: 400 }}>
        {sub ? `${sub.productId} · ${sub.store} · ${sub.status}${sub.currentPeriodEnd ? ` · period ends ${fmtDate(sub.currentPeriodEnd)}` : ""}${sub.isLifetime ? " · lifetime" : ""}` : "Free plan"}</span>
      <span>Dispute rule</span><span style={{ color: "var(--ink)", fontWeight: 400 }}>
        {impact.ownerDeleteDispute === "transfer_first"
          ? "Transfer first — family get the offer even if the owner asked for everything to go"
          : "Owner wins — the owner's choice stands"}</span>
    </div>
    {sub?.storeKeepsBilling && <Notice tone="amber">
      <b>The store keeps billing.</b> Deleting the PawCare account doesn&apos;t cancel an Apple or
      Google subscription, so the notice has to carry the cancellation route. Nobody should find this
      out from a bank statement.</Notice>}
  </>;
}

export function ScheduleDeletionModal({ userId, name, email, safetyCaseId, onClose, onDone }: {
  userId: string; name: string; email: string; safetyCaseId?: string | null;
  onClose: () => void; onDone?: () => void;
}) {
  const { data: impact, error } = useQuery(qk("deletion-impact", { userId }), () => repo().deletionImpact(userId));
  const { data: cfg } = useQuery(qk("moderation-config"), () => repo().moderationConfig());
  const [reason, setReason] = useState<ReasonCode>("terms_breach");
  const [note, setNote] = useState(""); const [facts, setFacts] = useState("");
  const [typed, setTyped] = useState(""); const [choices, setChoices] = useState<Record<string, "transfer" | "delete">>({});
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const [done, setDone] = useState<DeletionRequest | null>(null);

  if (done) return <Modal title="Deletion scheduled — nothing's gone yet" onClose={onClose} wide>
    <Notice tone="teal">
      <b>{name}&apos;s account is scheduled for {fmtDate(done.scheduledFor)}.</b> Until then the
      records stay readable, the export stays open, and the account is disabled so appeals and
      mistakes have somewhere to land. {done.offers.length
        ? `${done.offers.length} transfer offer(s) went to family; a pet only moves when deletion is prepared, so cancelling gives it back by never having taken it.`
        : "There was no family member to offer a pet to."}
      {done.hardDeleteBy && <> Hard deletion lands by {fmtDate(done.hardDeleteBy)}, inside GDPR&apos;s month.</>}
    </Notice>
    {facts.trim() && done.factsDelivered && <p className="small muted">
      The facts you wrote are queued with {name}&apos;s deletion notice
      {repo().mode === "demo" ? " (demo — no email leaves the building)" : ""}, in place of the standard
      wording. The transfer offers and household notices don&apos;t carry them — why we&apos;re deleting
      someone&apos;s account isn&apos;t their family&apos;s to read.</p>}
    {done.sessionRevoke && <Notice tone={done.sessionRevoke.state === "done" ? "teal" : "red"}>
      <b>Devices:</b> {done.sessionRevoke.detail}</Notice>}
    <p className="muted small">Cancel it any time before it&apos;s claimed, from Trust &amp; Safety → Scheduled deletions. Cancelling doesn&apos;t reinstate the account; that&apos;s a separate decision.</p>
    <div className="row"><button className="btn primary" onClick={onClose}>Done</button></div>
  </Modal>;

  if (!impact) return <Modal title={`Schedule deletion — ${name}`} onClose={onClose} wide><Loading error={error} /></Modal>;

  const typedOk = typed.trim().toLowerCase() === email.toLowerCase();
  const valid = typedOk && note.trim().length >= 5 && facts.trim().length >= FACTS_MIN;
  const submit = async () => {
    setBusy(true); setErr("");
    try {
      const d = await repo().scheduleDeletion({
        userId, reasonCode: reason, note: note.trim(), userFacingFacts: facts.trim(),
        typedConfirmation: typed.trim(), safetyCaseId: safetyCaseId ?? null,
        transferChoices: Object.fromEntries(impact.pets.map((p) => [p.petId, choices[p.petId] ?? "transfer"])),
      });
      ["user|", "users", "audit", "deletions", "safety"].forEach(invalidate);
      setDone(d); onDone?.();
      toast("Deletion scheduled", `${name} · ${fmtDate(d.scheduledFor)}. Nothing is instant.`);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  return <Modal title={`Schedule deletion — ${name}`} onClose={onClose} wide>
    <Notice tone="red">
      <b>This schedules a deletion. It doesn&apos;t delete anything today.</b>{" "}
      {cfg ? `The soft period is ${cfg.deletionSoftDays} days` : "The soft period runs first"}, family
      get the transfer offer and an export window, and the account is disabled meanwhile. There&apos;s
      no instant delete anywhere in this panel, because the database doesn&apos;t offer one.
    </Notice>
    <h3 style={{ marginTop: 0 }}>What this touches</h3>
    <ImpactPreview impact={impact} />

    {impact.pets.length > 0 && <>
      <h3>Per pet</h3>
      <p className="muted small" style={{ marginTop: 0 }}>
        Your choice is recorded with the request. Be aware of what the database does with it: for an
        admin or termination deletion, 0009 runs the family offer whenever family exists, whatever
        you pick here. The choice only decides things on a person&apos;s own request, and even there
        the dispute rule above can override it.
      </p>
      {impact.pets.map((p) => <div className="row" key={p.petId} style={{ marginBottom: 8 }}>
        <b style={{ minWidth: 120 }}>{p.name}</b>
        {(["transfer", "delete"] as const).map((c) => (
          <button key={c} className={`btn small${(choices[p.petId] ?? "transfer") === c ? " primary" : ""}`}
            onClick={() => setChoices((x) => ({ ...x, [p.petId]: c }))}>
            {c === "transfer" ? "Offer to family" : "Delete with the account"}</button>))}
        {p.transferCandidates.length === 0 && <span className="muted small">No family member exists, so an offer has nowhere to go.</span>}
      </div>)}
    </>}

    <div className="field" style={{ marginTop: 14 }}><label>Reason code</label>
      <select value={reason} onChange={(e) => setReason(e.target.value as ReasonCode)}>
        {REASONS.filter((r) => r.code !== "mistake_reversed").map((r) =>
          <option key={r.code} value={r.code}>{r.label} ({r.code})</option>)}
      </select>
      <div className="muted small" style={{ marginTop: 4 }}>
        A minimal hashed fraud record survives only for payment fraud, chargebacks, security attacks
        and finder scams{cfg ? `, for ${cfg.fraudRecordMonths} months` : ""}. Never for someone who asked to leave.
      </div>
    </div>
    <NoteAndFacts note={note} setNote={setNote} facts={facts} setFacts={setFacts} factsRequired name={name} />
    <div className="field">
      <label>Type {email} to confirm</label>
      <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off"
        placeholder="The account's email address" />
      <div className="muted small" style={{ marginTop: 4 }}>
        SQL checks this too, so a panel bug can&apos;t schedule the wrong row. Reason: {reasonLabel(reason)}.
      </div>
    </div>
    <Actions label="Schedule the deletion" danger disabled={!valid} busy={busy} err={err}
      onClose={onClose} onSubmit={() => void submit()} />
  </Modal>;
}
