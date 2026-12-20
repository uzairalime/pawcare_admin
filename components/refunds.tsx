"use client";
// Refunds: read-only for money, active for cases. Apple and Google are
// merchant of record, so there's no refund button here and no
// Approve/Decline that would approve nothing. What this screen can honestly
// do is keep the ledger, work the direct requests with their legal clocks,
// flag what webhooks miss, and show a customer's notices beside their case.
import Link from "next/link";
import { useState } from "react";
import { invalidate, qk, useQuery } from "@/lib/cache";
import { FLAG_LABEL, REFUND_KIND_LABEL, money, storeLabel } from "@/lib/moderation";
import { useRange } from "@/lib/range";
import { isDemoMode, repo } from "@/lib/repository";
import type { NoticeLogRow, RefundCase, RefundEvent, RefundRequestStatus } from "@/lib/types";
import { StatusPill } from "./moderation";
import { getSession } from "./shell";
import { DemoNotice } from "./trust-queues";
import { Card, Empty, Grid, Loading, Notice, Pill, Table, Tabs, fmtDate, toast } from "./ui";

const STATUS_LABEL: Record<RefundRequestStatus, string> = {
  new: "New", in_progress: "In progress", sent_to_store: "Sent to the store",
  refunded: "Refunded", closed_no_refund: "Closed, no refund",
};
const pretty = (s: string | null | undefined) => (s ?? "—").replaceAll("_", " ");

export function RefundsView() {
  const { range, label } = useRange();
  const { data, error } = useQuery(qk("refunds", { ...range }), () => repo().refunds(range));
  const [tab, setTab] = useState<"requests" | "ledger" | "flags" | "summary">("requests");
  if (!data) return <Card title="Refunds"><Loading error={error} /></Card>;

  const open = data.requests.filter((r) => !r.closedAt);
  // subscriptions.manage is the owner's; support reads the queue in full.
  const canManage = isDemoMode() || getSession()?.role === "owner";
  const overdue = open.filter((r) => r.isOverdue);
  return <>
    <DemoNotice what="refunds" />
    <Notice tone="teal">
      <b>The stores move the money; we work the cases.</b> There&apos;s no refund button in PawCare and
      there won&apos;t be one in v1, because Apple and Google decide refunds on their own rails.
      Records are never deleted whatever happens to the money — a refund ends Premium, and the pets,
      medical history, photos and reminders carry on.
      {!isDemoMode() && <> Until store products exist this will mostly be empty, and that&apos;s correct
        rather than broken.</>}
    </Notice>
    {!canManage && <Notice tone="lilac"><b>Your role reads refunds; the owner manages them.</b>
      Everything&apos;s visible, including the clocks — the status controls just aren&apos;t drawn, because
      the database would refuse them.</Notice>}
    {overdue.length > 0 && <Notice tone="red">
      <b>{overdue.length} withdrawal{overdue.length === 1 ? " is" : "s are"} past the refund deadline.</b>{" "}
      A valid cooling-off request carries a legal clock from the moment it arrives. This is the flag
      that matters most.</Notice>}

    <div className="kpis">
      <div className="kpi"><span className="kpi-label">Open requests</span><strong>{open.length}</strong>
        <span className="kpi-note">Current queue, whatever range you&apos;re looking at</span></div>
      <div className="kpi"><span className="kpi-label">Past deadline</span><strong>{data.summary.overdueRequests}</strong>
        <span className="kpi-note">Legal clock, not a house target</span></div>
      <div className="kpi"><span className="kpi-label">Ledger events</span><strong>{data.events.length}</strong>
        <span className="kpi-note">In {label}, chargebacks included</span></div>
      <div className="kpi"><span className="kpi-label">Reconciliation flags</span><strong>{data.reconciliation.length}</strong>
        <span className="kpi-note">What the webhooks missed</span></div>
    </div>

    <Tabs value={tab} onChange={setTab} tabs={[
      { key: "requests" as const, label: `Direct requests (${open.length} open)` },
      { key: "ledger" as const, label: "Ledger" },
      { key: "flags" as const, label: `Reconciliation (${data.reconciliation.length})` },
      { key: "summary" as const, label: "Summary" },
    ]} />

    {tab === "requests" && <Card title="Requests made to PawCare directly" accent="#D64545">
      <p className="muted small" style={{ marginTop: 0 }}>
        This is also the online withdrawal route. Deadlines are computed in SQL from config, so the
        countdown here can&apos;t drift from the law: the window runs from purchase, and a withdrawal
        inside it carries a refund deadline from the moment we received it. A late one is still a case;
        it just doesn&apos;t pretend to a statutory deadline it doesn&apos;t have. We help within{" "}
        {data.summary.goodwillRefundDays} days, no questions.
      </p>
      {data.requests.length === 0
        ? <Empty text="Nobody has asked us directly yet. Once Premium is on sale, cooling-off withdrawals and duplicate charges will land here with their clocks attached." />
        : data.requests.map((r) => <RequestRow key={r.id} r={r}
            notices={data.notices.filter((n) => n.userId === r.userId)}
            events={data.events.filter((e) => e.userId === r.userId)} canManage={canManage} />)}
    </Card>}

    {tab === "ledger" && <Card title={`Refunds and chargebacks that happened · ${label}`} accent="#8B7CF6">
      <p className="muted small" style={{ marginTop: 0 }}>
        Written by the RevenueCat webhook, including earlier periods the subscription row has already
        forgotten. RevenueCat has no refund event as such — refunds arrive as a cancellation with a
        reason — so unknowns stay unknown rather than becoming guesses.
      </p>
      {data.events.length === 0
        ? <Empty text="No refunds in this range. Before store products exist there can't be any, and an invented £0.00 total would be worse than saying so." />
        : <Table head={["When", "Customer", "Store", "Kind", "Amount", "Period", "Access now", "Started by"]}>
          {data.events.map((e) => <tr key={e.id}>
            <td>{fmtDate(e.refundedAt)}{e.environment === "sandbox" && <> <Pill tone="neutral">sandbox</Pill></>}</td>
            <td>{e.userId ? <Link href={`/users/${e.userId}`}>{e.ownerName || e.ownerEmail || e.userId.slice(0, 8)}</Link> : "Account gone"}
              <br /><span className="muted small">{e.ownerEmail} {e.countryCode ? `· ${e.countryCode}` : ""}</span></td>
            <td>{storeLabel(e.store)}<br /><span className="muted small">{e.productId ?? "—"}</span></td>
            <td><Pill tone={e.isChargeback ? "red" : "lilac"}>{e.isChargeback ? "Chargeback" : pretty(e.eventKind)}</Pill>
              {e.webhookEventType && <><br /><span className="muted small">{e.webhookEventType}</span></>}</td>
            <td><b>{money(e.amount, e.currency)}</b></td>
            <td className="small">{e.isLatestPeriod == null ? <span className="muted">Store didn&apos;t say</span>
              : e.isLatestPeriod ? "Latest period" : "Earlier period"}</td>
            <td><Pill tone={e.entitlementState === "revoked" ? "neutral" : e.entitlementState === "active" ? "amber" : "lilac"}>
              {pretty(e.entitlementState)}</Pill>
              {e.subscriptionStatus && <><br /><span className="muted small">subscription {pretty(e.subscriptionStatus)}</span></>}</td>
            <td className="small">{pretty(e.initiatedBy)}
              {e.originalTransactionId && <><br /><code className="small">{e.originalTransactionId}</code></>}</td>
          </tr>)}
        </Table>}
    </Card>}

    {tab === "flags" && <Card title="What the webhooks missed" accent="#E8B33C">
      {data.reconciliation.length === 0
        ? <Empty text="Nothing to reconcile. Every refund has a revoke, no access outlived the money, and no withdrawal is late." />
        : data.reconciliation.map((f, i) => <div className="alert-row" key={`${f.flag}-${f.refundEventId ?? f.refundRequestId ?? i}`}>
            <span className="sev" style={{ background: f.severity === "critical" || f.severity === "high" ? "#D64545" : "#D9930D" }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="row"><b>{FLAG_LABEL[f.flag] ?? pretty(f.flag)}</b>
                <Pill tone={f.severity === "critical" || f.severity === "high" ? "red" : "amber"}>{f.severity}</Pill>
                {f.store && <Pill tone="lilac">{storeLabel(f.store)}</Pill>}
                {f.amount != null && <span className="small">{money(f.amount, f.currency)}</span>}
                <span className="muted small">{fmtDate(f.eventAt)}</span></div>
              <p className="small" style={{ margin: "5px 0 0" }}>{String(f.detail.explanation ?? "")}</p>
              <div className="row" style={{ gap: 4, marginTop: 6 }}>
                {Object.entries(f.detail).filter(([k]) => k !== "explanation").map(([k, v]) => (
                  <Pill key={k} tone="neutral">{pretty(k)}: {String(v)}</Pill>))}
              </div>
              {f.userId && <p className="small" style={{ margin: "6px 0 0" }}>
                <Link href={`/users/${f.userId}`} style={{ fontWeight: 700, color: "#B85E08" }}>{f.userEmail ?? "Open the account"}</Link></p>}
            </div>
          </div>)}
      <p className="muted small">
        One flag deserves its honesty up front: family entitlement can&apos;t leak through PawCare,
        because Premium is per person. That check looks for the real leak — one store transaction
        entitling a household member after the payer&apos;s refund.
      </p>
    </Card>}

    {tab === "summary" && <Grid cols={2}>
      <Card title={`Money in ${label} — currencies never mixed`} accent="#1FA8A0">
        {data.summary.byCurrency.length === 0
          ? <Empty text="No refund money in this range, in any currency." />
          : <Table head={["Currency", "Store", "Kind", "Events", "Total"]}>
              {data.summary.byCurrency.map((x, i) => <tr key={i}>
                <td><b>{x.currency ?? "Not stated"}</b></td><td>{storeLabel(x.store)}</td>
                <td>{pretty(x.eventKind)}</td><td>{x.events}</td>
                <td><b>{money(x.amount, x.currency)}</b></td></tr>)}
            </Table>}
        <p className="muted small">Pounds and euros don&apos;t add up, and a total that pretends otherwise is worse than no total. There&apos;s deliberately no grand total row.</p>
      </Card>
      <Card title="Requests in this range" accent="#EF7FA6">
        {Object.keys(data.summary.requests).length === 0
          ? <Empty text="No direct requests arrived in this range." />
          : <>
            <h3 style={{ marginTop: 0 }}>By status</h3>
            <div className="stat-list">{Object.entries(data.summary.requests).map(([k, v]) => (
              <div key={k}><span>{STATUS_LABEL[k as RefundRequestStatus] ?? pretty(k)}</span><b>{v}</b></div>))}</div>
            <h3>By kind</h3>
            <div className="stat-list">{Object.entries(data.summary.requestsByKind).map(([k, v]) => (
              <div key={k}><span>{REFUND_KIND_LABEL[k] ?? pretty(k)}</span><b>{v}</b></div>))}</div>
          </>}
        <p className="muted small">
          The queue itself ignores the date bar — an overdue withdrawal from last month doesn&apos;t stop
          mattering because you&apos;re looking at seven days. {data.summary.overdueRequests} overdue now.
        </p>
      </Card>
    </Grid>}
  </>;
}

function RequestRow({ r, notices, events, canManage }: { r: RefundCase; notices: NoticeLogRow[]; events: RefundEvent[]; canManage: boolean }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<RefundRequestStatus>(r.status);
  const [action, setAction] = useState(r.actionTaken ?? "");
  const [eventId, setEventId] = useState(r.refundEventId ?? "");
  const [checked, setChecked] = useState<Record<number, boolean>>({});
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const closing = ["refunded", "closed_no_refund"].includes(status);
  const days = r.refundDueBy ? Math.ceil((Date.parse(r.refundDueBy) - Date.now()) / 86400000) : null;

  const googleSteps = [
    "Find the transaction in RevenueCat and copy the Play order ID — don't refund from a name alone.",
    "In Play Console, open the order and check the amount, currency and period match this request.",
    "Issue the refund there, and revoke the entitlement if Play asks. PawCare can't do either from here.",
    "Wait for the webhook, then link the ledger event below. If it doesn't arrive, reconciliation will flag it.",
    "Tell the customer the records and reminders carry on free, and when the store says the money lands.",
  ];

  return <div style={{
    borderBottom: "1px solid #F6EFE3", padding: "14px 0",
    ...(r.isOverdue ? { background: "#FFF3F2", borderRadius: 12, padding: "14px 12px" } : {}) }}>
    <div className="row">
      <Link href={`/users/${r.userId}`} style={{ fontWeight: 800, color: "#B85E08" }}>{r.displayName || r.userEmail}</Link>
      <span className="muted small">{r.userEmail}{r.countryCode ? ` · ${r.countryCode}` : ""}</span>
      <Pill tone="lilac">{REFUND_KIND_LABEL[r.kind] ?? pretty(r.kind)}</Pill>
      {r.store && <Pill tone="orange">{storeLabel(r.store)}</Pill>}
      <Pill tone={r.closedAt ? "green" : "amber"}>{STATUS_LABEL[r.status]}</Pill>
      {r.accountStatus && r.accountStatus !== "active" && <StatusPill status={r.accountStatus} />}
      {r.isOverdue && <Pill tone="red">Overdue — was due {fmtDate(r.refundDueBy)}</Pill>}
      {!r.isOverdue && days != null && !r.closedAt &&
        <Pill tone={days <= 3 ? "red" : "amber"}>Refund due {fmtDate(r.refundDueBy)} · {days} day{days === 1 ? "" : "s"}</Pill>}
    </div>
    <p className="small" style={{ margin: "8px 0 0", whiteSpace: "pre-wrap" }}>“{r.message}”</p>
    <p className="muted small" style={{ margin: "6px 0 0" }}>
      Received {fmtDate(r.receivedAt)}
      {r.purchaseAt && <> · bought {fmtDate(r.purchaseAt)}</>}
      {r.plan && <> · {r.plan}</>}
      {r.statutoryWindowEnds && <> · cooling-off window {r.withinStatutoryWindow ? "ended" : "had already ended"} {fmtDate(r.statutoryWindowEnds)}
        {r.withinStatutoryWindow ? " (they were inside it)" : " (this arrived late, so it's goodwill, not statute)"}</>}
      {!r.statutoryWindowEnds && r.kind === "cooling_off" && <> · no purchase date, so no statutory clock could be computed</>}
    </p>
    {r.actionTaken && <p className="small"><b>What we did:</b> {r.actionTaken}</p>}

    <div className="row" style={{ marginTop: 10 }}>
      <button className="btn small" onClick={() => setOpen(!open)}>
        {open ? "Close" : r.closedAt ? "Notices and detail" : "Work this request"}</button>
      <span className="muted small">{notices.length} notice{notices.length === 1 ? "" : "s"} on file for this customer</span>
    </div>

    {open && <div style={{ marginTop: 14 }}>
      <Grid cols={2}>
        <div>
          {r.store === "play_store" && !r.closedAt && <>
            <h3 style={{ marginTop: 0 }}>Google: we can refund, just not from here</h3>
            <div className="row" style={{ marginBottom: 10 }}>
              <a className="btn small primary" href="https://app.revenuecat.com/" target="_blank" rel="noreferrer">RevenueCat ↗</a>
              <a className="btn small" href="https://play.google.com/console/" target="_blank" rel="noreferrer">Play Console ↗</a>
            </div>
            {googleSteps.map((s, i) => <label key={s} className="small" style={{
              display: "flex", gap: 8, alignItems: "flex-start", fontWeight: 400,
              color: "var(--ink)", marginBottom: 8, cursor: "pointer" }}>
              <input type="checkbox" checked={Boolean(checked[i])} style={{ width: "auto", marginTop: 2 }}
                onChange={(e) => setChecked((x) => ({ ...x, [i]: e.target.checked }))} />
              <span>{s}</span></label>)}
          </>}
          {r.store === "app_store" && <Notice tone="amber">
            <b>Apple decides this one, and we can&apos;t refund or cancel it for them.</b> That isn&apos;t
            us being difficult — Apple is the merchant of record, and developers don&apos;t get a refund
            button. Send them to <a href="https://reportaproblem.apple.com/" target="_blank" rel="noreferrer"
              style={{ fontWeight: 700, color: "#B85E08" }}>reportaproblem.apple.com</a> with the purchase
            date, offer a comp if the fault was ours, and make clear the records and reminders stay either
            way. When Apple acts, the webhook puts it in the ledger.
          </Notice>}
          {!r.store && <Notice tone="lilac">
            No store on this request, so ask where they bought it before promising anything. The route
            is completely different on each side.</Notice>}

          {!r.closedAt && canManage && <>
            <div className="field"><label>Status</label>
              <select value={status} onChange={(e) => setStatus(e.target.value as RefundRequestStatus)}>
                {(Object.keys(STATUS_LABEL) as RefundRequestStatus[]).map((s) => (
                  <option key={s} value={s}>{STATUS_LABEL[s]}</option>))}
              </select>
              <div className="muted small" style={{ marginTop: 4 }}>
                “Refunded” means the store actually refunded it. There&apos;s no Approve here, because
                approving nothing would be theatre.
              </div>
            </div>
            {events.length > 0 && <div className="field"><label>Ledger event</label>
              <select value={eventId} onChange={(e) => setEventId(e.target.value)}>
                <option value="">Not linked yet</option>
                {events.map((e) => <option key={e.id} value={e.id}>
                  {fmtDate(e.refundedAt)} · {pretty(e.eventKind)} · {money(e.amount, e.currency)} · {storeLabel(e.store)}</option>)}
              </select></div>}
            <div className="field"><label>What we did{closing ? " (required to close)" : ""}</label>
              <textarea rows={3} value={action} onChange={(e) => setAction(e.target.value)}
                placeholder="In words the customer could read: “Refunded in Play Console on 20 December; RevenueCat revoked Premium and every record stayed.”" /></div>
            {err && <Notice tone="red">{err}</Notice>}
            <button className="btn primary" disabled={busy || (closing && action.trim().length < 5)} onClick={async () => {
              setBusy(true); setErr("");
              try {
                await repo().updateRefundRequest(r.id, status, action, eventId || null);
                invalidate("refunds"); invalidate("audit");
                toast("Request updated", STATUS_LABEL[status]);
              } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
            }}>{busy ? "Working…" : "Save"}</button>
          </>}
        </div>

        <div>
          <h3 style={{ marginTop: 0 }}>Notices for this customer</h3>
          <p className="muted small">“Did we remind them?” is the question that matters. Queued mail
            appears too, because a notice stuck behind a missing Brevo key shouldn&apos;t read as one we
            never tried to send.</p>
          {notices.length === 0
            ? <Empty text="No notices on file. If they bought Premium, the cooling-off notice should be here — its absence is itself a finding." />
            : notices.map((n) => <div className="alert-row" key={n.id}>
                <span className="sev" style={{ background: n.status === "sent" ? "#1FA8A0" : n.status === "failed" || n.status === "bounced" ? "#D64545" : "#D9930D" }} />
                <div>
                  <div className="row"><b>{pretty(n.templateKey)}</b>
                    <Pill tone={n.status === "sent" ? "green" : n.status === "queued" || n.status === "sending" ? "amber" : "red"}>{pretty(n.status)}</Pill>
                    <span className="muted small">{fmtDate(n.at)}{n.provider ? ` · ${n.provider}` : ""}</span></div>
                  {n.error && <div className="small" style={{ marginTop: 3 }}>{n.error}</div>}
                  {n.providerMessageId && <div className="muted small"><code>{n.providerMessageId}</code></div>}
                </div>
              </div>)}
        </div>
      </Grid>
    </div>}
  </div>;
}
