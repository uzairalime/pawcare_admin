"use client";
// Support: the ticket queue and the waitlist. Internal notes are labelled
// owner-invisible wherever they appear, and a CSV export writes its audit
// entry before the file exists, not after.
import Link from "next/link";
import { useMemo, useState } from "react";
import { invalidate, qk, useQuery } from "@/lib/cache";
import { useRange } from "@/lib/range";
import { repo } from "@/lib/repository";
import type { SupportTicket } from "@/lib/types";
import {
  Card, Empty, Grid, Kpis, Loading, Notice, Page, Pill, QrAlertsCard, Table, Tabs, fmtDate, toast, toneFor,
} from "@/components/ui";

type Tab = "tickets" | "waitlist";

const STATUSES = ["open", "pending", "resolved", "closed"] as const;
const PRIORITIES = ["low", "normal", "high", "urgent"] as const;

const priorityTone = (p: string) =>
  p === "urgent" || p === "high" ? "red" : p === "normal" ? "lilac" : "neutral";

/** Quote every cell and double inner quotes, so a comma in a name can’t shift a column. */
const csvCell = (v: string) => `"${v.replaceAll('"', '""')}"`;

export default function SupportPage() {
  const { range, label } = useRange();
  const [tab, setTab] = useState<Tab>("tickets");
  const [status, setStatus] = useState("all");
  const [priority, setPriority] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [exporting, setExporting] = useState(false);
  const [wq, setWq] = useState(""); const [wc, setWc] = useState("all");

  const { data, error: loadError } = useQuery(
    qk("support", { ...range }),
    () => repo().support(range),
  );

  const tickets = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rank = (t: SupportTicket) => PRIORITIES.length - PRIORITIES.indexOf(t.priority);
    return (data?.tickets ?? [])
      .filter((t) =>
        (status === "all" || t.status === status) &&
        (priority === "all" || t.priority === priority) &&
        (!q || t.subject.toLowerCase().includes(q) || t.user.toLowerCase().includes(q)))
      // Open and urgent first: a queue should read as an order of work.
      .sort((a, b) => {
        const open = (t: SupportTicket) => (t.status === "open" || t.status === "pending" ? 0 : 1);
        return open(a) - open(b) || rank(a) - rank(b) || b.createdAt.localeCompare(a.createdAt);
      });
  }, [data, status, priority, search]);

  if (!data) {
    return (
      <Page title="Support" sub="Owner tickets and the launch waitlist.">
        <Loading error={loadError} />
      </Page>
    );
  }

  const waitlist = data.waitlist.filter((w) => (wc === "all" || w.country === wc) && (!wq.trim() || `${w.email} ${w.pets}`.toLowerCase().includes(wq.trim().toLowerCase())));
  const selected = data.tickets.find((t) => t.id === selectedId) ?? null;
  const waiting = data.tickets.filter((t) => t.status === "open" || t.status === "pending");

  async function exportWaitlist() {
    if (!data || exporting) return;
    setExporting(true); setError(""); setNotice("");
    try {
      // Audited first. If the audit write fails, no file is produced at all.
      await repo().logExport(`waitlist ${range.start} to ${range.end} (${data.waitlist.length} rows)`);
      const csv = [
        ["email", "country", "pets", "joined"].join(","),
        ...data.waitlist.map((w) => [w.email, w.country, w.pets, w.at].map(csvCell).join(",")),
      ].join("\r\n");
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `pawcare-waitlist-${range.start}-to-${range.end}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice(`Exported ${data.waitlist.length} waitlist rows for ${label}. The export is in the audit log under your name.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setExporting(false);
    }
  }

  return (
    <Page
      title="Support & Waitlist"
      sub={`Tickets and waitlist for ${label}. “Open now” is the queue as it stands, whatever range you’re looking at — nobody’s ticket stops being open because you changed a filter.`}
    >
      <Kpis items={data.kpis} />
      {error && <Notice tone="red"><b>That didn’t go through.</b> {error}</Notice>}
      {notice && <Notice tone="teal">{notice}</Notice>}

      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "tickets", label: `Tickets${waiting.length ? ` · ${waiting.length} waiting` : ""}` },
          { key: "waitlist", label: `Waitlist · ${data.waitlist.length} in range` },
        ]}
      />

      {tab === "tickets" && (
        <>
          <div className="filters">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search subject or owner"
              aria-label="Search tickets"
            />
            <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
              <option value="all">Every status</option>
              {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <select value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="Priority">
              <option value="all">Every priority</option>
              {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            {(search || status !== "all" || priority !== "all") && (
              <button className="btn small" onClick={() => { setSearch(""); setStatus("all"); setPriority("all"); }}>
                Clear filters
              </button>
            )}
          </div>

          <Grid cols={2}>
            <Card title={`Queue (${tickets.length})`} accent="#F07D1A">
              <p className="muted small" style={{ marginTop: 0 }}>
                Open and pending tickets stay in the queue even when they were created
                before this range. Resolved and closed ones follow the range.
              </p>
              {tickets.length ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {tickets.map((t) => (
                    <button
                      key={t.id}
                      className={`pet-chip${selected?.id === t.id ? " on" : ""}`}
                      onClick={() => setSelectedId(t.id)}
                      aria-pressed={selected?.id === t.id}
                    >
                      <span
                        className="sev"
                        style={{ background: t.priority === "urgent" || t.priority === "high" ? "#D64545" : t.status === "open" ? "#F07D1A" : "#E3D7C4", alignSelf: "stretch" }}
                      />
                      <span style={{ minWidth: 0 }}>
                        <b>{t.subject}</b>
                        <span className="muted small" style={{ display: "block" }}>
                          {t.user} · {fmtDate(t.createdAt)} · {t.platform} {t.appVersion}
                        </span>
                        <span className="row" style={{ marginTop: 6 }}>
                          <Pill tone={toneFor(t.status)}>{t.status}</Pill>
                          <Pill tone={priorityTone(t.priority)}>{t.priority}</Pill>
                          {t.internalNotes.length > 0 && (
                            <Pill tone="lilac">{t.internalNotes.length} internal note{t.internalNotes.length === 1 ? "" : "s"}</Pill>
                          )}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              ) : <Empty text="No tickets match these filters. A quiet queue is a good queue." />}
            </Card>

            {selected ? (
              <TicketDetail key={selected.id} ticket={selected} />
            ) : (
              <Card title="Ticket" accent="#8B7CF6">
                <Empty text="Pick a ticket from the queue and it’ll open here, with the owner’s words first and our notes underneath." />
              </Card>
            )}
          </Grid>
        </>
      )}

      {tab === "waitlist" && (
        <Card title={`Waitlist · ${label}`} accent="#1FA8A0">
          <div className="stat-list" style={{ marginBottom: 14 }}>
            <div><span>In this range</span><b>{data.waitlist.length}</b></div>
            <div><span>United Kingdom</span><b>{data.waitlist.filter((w) => w.country === "GB").length}</b></div>
            <div><span>Ireland</span><b>{data.waitlist.filter((w) => w.country === "IE").length}</b></div>
            <div><span>Dog owners</span><b>{data.waitlist.filter((w) => /dog/i.test(w.pets)).length}</b></div>
            <div><span>Cat owners</span><b>{data.waitlist.filter((w) => /cat/i.test(w.pets)).length}</b></div>
          </div>
          <Notice>
            These people asked to hear about a launch, nothing more. Exporting the list
            writes an audit entry first — if that write fails, no file appears — and the
            CSV covers this date range only.
          </Notice>
          <div className="row" style={{ marginBottom: 14 }}>
            <button
              className="btn primary"
              disabled={exporting || !data.waitlist.length}
              onClick={() => void exportWaitlist()}
            >
              {exporting ? "Auditing, then exporting…" : `Export ${data.waitlist.length} rows as CSV`}
            </button>
          </div>
          <div className="filters">
            <input value={wq} onChange={(e) => setWq(e.target.value)} placeholder="Search email or pet" aria-label="Search waitlist" />
            <select value={wc} onChange={(e) => setWc(e.target.value)} aria-label="Waitlist country">
              <option value="all">UK &amp; Ireland</option><option value="GB">🇬🇧 United Kingdom</option><option value="IE">🇮🇪 Ireland</option>
            </select>
            <span className="muted small">{waitlist.length} of {data.waitlist.length} in range</span>
          </div>
          {waitlist.length ? (
            <Table head={["Email", "Country", "Pets", "Joined"]}>
              {waitlist.map((w) => (
                <tr key={`${w.email}-${w.at}`}>
                  <td>{w.email}</td>
                  <td><Pill tone={w.country === "IE" ? "amber" : "teal"}>{w.country}</Pill></td>
                  <td>{w.pets}</td>
                  <td>{fmtDate(w.at)}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty text="Nobody matches — widen the range or clear the search before reading anything into that." />}
        </Card>
      )}
      <div style={{ height: 16 }} />
      <QrAlertsCard alerts={data.qrAlerts} />
    </Page>
  );
}

function TicketDetail({ ticket }: { ticket: SupportTicket }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function update(patch: { status?: string; priority?: string; note?: string }, what: string, done: string) {
    setBusy(what); setError(""); setNotice("");
    try {
      await repo().updateTicket(ticket.id, patch);
      invalidate("support");
      setNotice(done); toast("Ticket updated", done);
      if (patch.note) setNote("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  }

  return (
    <Card title={ticket.subject} accent="#8B7CF6">
      <div className="row" style={{ marginBottom: 10 }}>
        <Pill tone={toneFor(ticket.status)}>{ticket.status}</Pill>
        <Pill tone={priorityTone(ticket.priority)}>{ticket.priority} priority</Pill>
        <Pill tone="neutral">{ticket.kind}</Pill>
        {ticket.tags.map((t) => <Pill key={t} tone="lilac">{t}</Pill>)}
      </div>

      <p className="muted small" style={{ marginTop: 0 }}>
        {ticket.userId
          ? <Link href={`/users/${ticket.userId}`} style={{ fontWeight: 700, color: "#B85E08" }}>{ticket.user} →</Link>
          : <b>{ticket.user}</b>}
        {" · "}{fmtDate(ticket.createdAt)} · {ticket.platform} · app {ticket.appVersion}
      </p>

      <h3>What the owner wrote</h3>
      <p style={{ whiteSpace: "pre-wrap" }}>{ticket.body}</p>
      <p className="muted small">
        Their pet’s medical rows aren’t on this screen. Metadata first, and break-glass
        with a reason only if the ticket genuinely needs it.
      </p>

      {error && <Notice tone="red"><b>That didn’t save.</b> {error}</Notice>}
      {notice && <Notice tone="teal">{notice}</Notice>}

      <div className="row" style={{ marginBottom: 14 }}>
        {(ticket.status === "open") && <button className="btn small primary" disabled={Boolean(busy)} onClick={() => void update({ status: "pending" }, "status", "Started — it's yours now.")}>Start</button>}
        {(ticket.status === "open" || ticket.status === "pending") && <button className="btn small" disabled={Boolean(busy)} onClick={() => void update({ status: "resolved" }, "status", "Resolved. The owner can reopen it if it isn't really fixed.")}>Resolve</button>}
        {(ticket.status === "resolved" || ticket.status === "closed") && <button className="btn small primary" disabled={Boolean(busy)} onClick={() => void update({ status: "open" }, "status", "Reopened and back in the queue.")}>Reopen</button>}
      </div>
      <Grid cols={2}>
        <div className="field">
          <label htmlFor="ticket-status">Status</label>
          <select
            id="ticket-status"
            value={ticket.status}
            disabled={Boolean(busy)}
            onChange={(e) => void update({ status: e.target.value }, "status", `Ticket is now ${e.target.value}.`)}
          >
            {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="ticket-priority">Priority</label>
          <select
            id="ticket-priority"
            value={ticket.priority}
            disabled={Boolean(busy)}
            onChange={(e) => void update({ priority: e.target.value }, "priority", `Priority set to ${e.target.value}.`)}
          >
            {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </div>
      </Grid>

      <div className="locked">
        <b>🔒 Internal notes — the owner can never read these</b>
        <p className="muted small">
          Row-level security keeps this table away from owner sessions entirely; it isn’t a
          hidden field in the app. Write plainly, and still write as if a colleague will
          read it in six months.
        </p>
        {ticket.internalNotes.length ? (
          ticket.internalNotes.map((n, i) => (
            <div className="alert-row" key={`${n.at}-${i}`}>
              <span className="sev" style={{ background: "#8B7CF6" }} />
              <div>
                <span style={{ whiteSpace: "pre-wrap" }}>{n.body}</span>
                <div className="muted small">{n.author} · {fmtDate(n.at)}</div>
              </div>
            </div>
          ))
        ) : <p className="muted small">No internal notes yet.</p>}

        <div className="field" style={{ marginTop: 14 }}>
          <label htmlFor="ticket-note">Add an internal note</label>
          <textarea
            id="ticket-note"
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="What you checked, what you’re waiting on, what not to promise"
          />
        </div>
        <button
          className="btn primary"
          disabled={Boolean(busy) || note.trim().length < 2}
          onClick={() => void update({ note: note.trim() }, "note", "Internal note saved. The owner sees none of it.")}
        >
          {busy === "note" ? "Saving…" : "Save internal note"}
        </button>
      </div>
    </Card>
  );
}
