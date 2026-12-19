"use client";
// Settings: who can get in, what they've done, what the app shows, and why
// the walls are where they are. The audit tab has no edit or delete UI
// because the schema has no edit or delete path — that's the point.
import { useMemo, useState } from "react";
import { repo } from "@/lib/repository";
import { invalidate, qk, useQuery } from "@/lib/cache";
import { useRange } from "@/lib/range";
import type { AdminAccount, AdminRole, FeatureFlag, SettingsData } from "@/lib/types";
import { Card, Empty, Grid, Loading, Modal, Notice, Page, Pill, Table, Tabs, Toggle, downloadCsv, fmtDate, toast, toneFor } from "@/components/ui";

type Tab = "admins" | "audit" | "flags" | "security";
const ROLES: { key: AdminRole; label: string; tone: string; blurb: string }[] = [
  { key: "owner", label: "Owner", tone: "orange", blurb: "Everything the panel allows, including managing admins." },
  { key: "support", label: "Support", tone: "teal", blurb: "Users, tickets, break-glass with a reason. No config, no admins." },
  { key: "content", label: "Content", tone: "lilac", blurb: "Reference data, config and help copy. No user directory." },
  { key: "read_only", label: "Read only", tone: "neutral", blurb: "Directory metadata and the audit log. Writes nothing." },
];
const roleOf = (r: string) => ROLES.find((x) => x.key === r) ?? ROLES[3];
const fmtTime = (d: string) => {
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? d : t.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";
};

/* ------------------------------------------------------------ admins --- */
function AdminRow({ a }: { a: AdminAccount }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const act = async () => {
    setBusy(true); setErr("");
    try { await repo().upsertAdmin(a.email, a.role, !a.active); invalidate("settings"); invalidate("audit"); setConfirm(false); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); setConfirm(false); } finally { setBusy(false); }
  };
  return <tr>
    <td><b>{a.name}</b><div className="muted small">{a.email}</div>{err && <div className="err" style={{ marginTop: 4 }}>{err}</div>}</td>
    <td><Pill tone={roleOf(a.role).tone}>{roleOf(a.role).label}</Pill></td>
    <td>{a.mfa ? <Pill tone="green">TOTP enrolled</Pill> : <Pill tone="amber">No TOTP yet</Pill>}</td>
    <td>{a.lastActive ? fmtDate(a.lastActive) : <span className="muted">Never signed in</span>}</td>
    <td><Pill tone={a.active ? "green" : "neutral"}>{a.active ? "Active" : "Inactive"}</Pill></td>
    <td>{confirm
      ? <div className="row"><button className={`btn small${a.active ? " danger" : " primary"}`} disabled={busy} onClick={act}>{busy ? "Working…" : a.active ? "Yes, deactivate" : "Yes, reactivate"}</button>
          <button className="btn small" onClick={() => setConfirm(false)}>Cancel</button></div>
      : <button className={`btn small${a.active ? " danger" : ""}`} onClick={() => { setErr(""); setConfirm(true); }}>{a.active ? "Deactivate" : "Reactivate"}</button>}
    </td>
  </tr>;
}

function InviteForm({ existing }: { existing: string[] }) {
  const [email, setEmail] = useState(""); const [role, setRole] = useState<AdminRole>("support");
  const [err, setErr] = useState(""); const [done, setDone] = useState(""); const [busy, setBusy] = useState(false);
  const clean = email.trim().toLowerCase();
  const valid = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean);
  return <div>
    <div className="field"><label>Email</label>
      <input type="email" value={email} placeholder="name@example.co.uk" onChange={(e) => { setEmail(e.target.value); setDone(""); setErr(""); }} /></div>
    <div className="field"><label>Role</label>
      <select value={role} onChange={(e) => setRole(e.target.value as AdminRole)}>
        {ROLES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
      </select>
      <div className="muted small" style={{ marginTop: 5 }}>{roleOf(role).blurb}</div></div>
    {err && <div className="err" style={{ marginBottom: 8 }}>{err}</div>}
    {done && <Notice tone="teal">{done}</Notice>}
    <button className="btn primary" disabled={busy || !valid} onClick={async () => {
      if (existing.includes(clean)) { setErr("That email is already an admin. Deactivate or reactivate them in the table instead — this form won't quietly change someone's role."); return; }
      setBusy(true); setErr("");
      try {
        await repo().upsertAdmin(clean, role, true); invalidate("settings"); invalidate("audit");
        toast("Admin invited", `${clean} · ${roleOf(role).label}. TOTP still required.`); setDone(`${clean} is on the allowlist as ${roleOf(role).label}. They still can't do anything until they sign in and enrol TOTP — the panel requires aal2 on every request.`);
        setEmail("");
      } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
    }}>{busy ? "Adding…" : "Add to allowlist"}</button>
    <p className="muted small" style={{ marginBottom: 0 }}>There&apos;s no self-signup and no password in this form. An invite is just an allowlist row; the person sets their own credentials and enrols their own authenticator.</p>
  </div>;
}

function AdminsTab({ data }: { data: SettingsData }) {
  const activeOwners = data.admins.filter((a) => a.role === "owner" && a.active).length;
  return <>
    <Grid cols={2}>
      <Card title="Admins" accent="#F07D1A" span>
        {activeOwners <= 1 && <Notice tone="amber"><b>One active owner.</b> The database refuses to deactivate the last one, so you can&apos;t lock yourself out — but a second owner is still worth having before launch, if only for holidays.</Notice>}
        <Table head={["Person", "Role", "MFA", "Last active", "State", ""]}>
          {data.admins.map((a) => <AdminRow key={`${a.id}-${a.active}-${a.role}`} a={a} />)}
        </Table>
        <p className="muted small" style={{ marginBottom: 0 }}>Deactivation is immediate and reversible; the account, its audit history and its name on past actions all stay. Nobody gets deleted from the record.</p>
      </Card>
      <Card title="Invite an admin" accent="#1FA8A0">
        <InviteButton existing={data.admins.map((a) => a.email.toLowerCase())} />
      </Card>
      <Card title="What each role is for" accent="#EF7FA6">
        {ROLES.map((r) => <div className="alert-row" key={r.key}>
          <div style={{ minWidth: 96 }}><Pill tone={r.tone}>{r.label}</Pill></div>
          <div className="small">{r.blurb}</div>
        </div>)}
        <p className="muted small" style={{ marginBottom: 0, marginTop: 10 }}>Roles are checked in the database on every call, not hidden in the interface. A support account calling a config endpoint directly gets refused, buttons or no buttons.</p>
      </Card>
    </Grid>
    <Card title="Permission matrix" accent="#8B7CF6">
      <Table head={["Permission", "Owner", "Support", "Content", "Read only"]}>
        {data.permissions.map((p) => {
          // "nobody" rows (prices) mean nobody — the stores own prices, owners included.
          const nobody = /nobody/i.test(p.permission);
          const cell = (v: boolean) => !nobody && v
            ? <span style={{ color: "var(--green)", fontWeight: 800 }}>✓</span>
            : <span className="muted">—</span>;
          return <tr key={p.permission}>
            <td><b>{p.permission}</b></td>
            <td>{cell(p.owner)}</td><td>{cell(p.support)}</td><td>{cell(p.content)}</td><td>{cell(p.read_only)}</td>
          </tr>;
        })}
      </Table>
      <p className="muted small" style={{ marginBottom: 0 }}>This mirrors the permission checks in the tested schema; it isn&apos;t a second place to configure them. Note the last row: editing prices isn&apos;t an owner power that&apos;s switched off — no write path exists at all, because the app stores own prices.</p>
    </Card>
  </>;
}

/* ------------------------------------------------------------- audit --- */
function AuditTab() {
  const { range, label } = useRange();
  const { data, loading, error } = useQuery(qk("audit", { ...range }), () => repo().audit(range));
  const [q, setQ] = useState(""); const [actor, setActor] = useState("all");
  const actors = useMemo(() => [...new Set((data ?? []).map((a) => a.actor))].sort(), [data]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return [...(data ?? [])]
      .filter((a) => actor === "all" || a.actor === actor)
      .filter((a) => !needle || [a.action, a.actor, a.target, a.targetType, a.reason ?? "", a.before ?? "", a.after ?? ""].join(" ").toLowerCase().includes(needle))
      .sort((a, b) => b.at.localeCompare(a.at));
  }, [data, q, actor]);

  if (loading || error || !data) return <Loading error={error} />;
  return <Card title={`Audit log — ${shown.length} of ${data.length} entries (${label})`} accent="#8B7CF6">
    <Notice tone="lilac"><b>Append-only, and there&apos;s nothing to click that changes that.</b> No edit or delete UI exists anywhere in this panel, because the schema grants no update or delete on the audit table to anyone — owner included. If an entry is wrong, the fix is another entry explaining it.</Notice>
    <div className="filters">
      <input value={q} placeholder="Filter by action, target or reason… (try break_glass)" onChange={(e) => setQ(e.target.value)} />
      <select value={actor} onChange={(e) => setActor(e.target.value)} aria-label="Filter by actor">
        <option value="all">Everyone</option>
        {actors.map((a) => <option key={a} value={a}>{a}</option>)}
      </select>
      {(q || actor !== "all") && <button className="btn small" onClick={() => { setQ(""); setActor("all"); }}>Clear filters</button>}
      <button className="btn small" disabled={!shown.length} onClick={async () => {
        await repo().logExport(`audit log (${shown.length} entries, ${label})`);
        downloadCsv("pawcare-audit-log.csv", ["when","who","action","target_type","target","reason","before","after"],
          shown.map((a) => [a.at, a.actor, a.action, a.targetType, a.target, a.reason ?? "", a.before ?? "", a.after ?? ""]));
        toast("Audit log exported", "The export itself just became an audit entry, which is as it should be.");
      }}>Export CSV</button>
    </div>
    {shown.length === 0 ? <Empty text={data.length === 0 ? "Nothing audited in this range yet. Do something in the panel — lift a block, flip a flag — and it lands here immediately." : "No entries match those filters."} /> :
    <Table head={["When", "Who", "Action", "Target", "Reason", "Before → after"]}>
      {shown.map((a) => <tr key={a.id}>
        <td className="small" style={{ whiteSpace: "nowrap" }}>{fmtTime(a.at)}</td>
        <td><b>{a.actor}</b></td>
        <td><Pill tone={a.action.startsWith("break_glass") ? "red" : a.action.startsWith("privacy") ? "pink" : "lilac"}>{a.action}</Pill></td>
        <td className="small">{a.target}<div className="muted small">{a.targetType}</div></td>
        <td className="small">{a.reason ?? <span className="muted">—</span>}</td>
        <td className="small">{a.before != null || a.after != null
          ? <span><span className="muted">{a.before ?? "—"}</span> → <b>{a.after ?? "—"}</b></span>
          : <span className="muted">—</span>}</td>
      </tr>)}
    </Table>}
    <p className="muted small" style={{ marginBottom: 0 }}>Break-glass grants and reads, suspensions, blocks, config publishes, flag flips, exports and admin changes all land here with the reason that was typed at the time. Kept six years, pseudonymised — long enough to answer a regulator, not long enough to be a liability.</p>
  </Card>;
}

/* ------------------------------------------------------------- flags --- */
function FlagRow({ f }: { f: FeatureFlag }) {
  const [rollout, setRollout] = useState(f.rollout);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const save = async (enabled: boolean, pct: number) => {
    setBusy(true); setErr("");
    try { await repo().setFeatureFlag(f.key, enabled, pct); invalidate("settings"); invalidate("content"); invalidate("audit"); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); setRollout(f.rollout); } finally { setBusy(false); }
  };
  return <tr>
    <td><code className="small"><b>{f.key}</b></code><div className="muted small">{f.description}</div>{err && <div className="err">{err}</div>}</td>
    <td>{f.countries.length ? f.countries.map((c) => <Pill key={c} tone="teal">{c}</Pill>) : <span className="muted small">Nowhere yet</span>}</td>
    <td><Toggle on={f.enabled} label={f.enabled ? "On" : "Off"} onChange={(v) => { if (!busy) void save(v, v && rollout === 0 ? 100 : rollout); }} /></td>
    <td style={{ minWidth: 190 }}>
      <div className="row">
        <input type="range" min={0} max={100} step={5} value={rollout} disabled={!f.enabled || busy}
          style={{ flex: 1, padding: 0, border: 0 }} aria-label={`Rollout for ${f.key}`}
          onChange={(e) => setRollout(Number(e.target.value))} />
        <b className="small" style={{ minWidth: 38, textAlign: "right" }}>{rollout}%</b>
        {rollout !== f.rollout && <button className="btn small primary" disabled={busy} onClick={() => void save(f.enabled, rollout)}>{busy ? "…" : "Apply"}</button>}
      </div>
    </td>
    <td className="muted small">{fmtDate(f.updated)}</td>
  </tr>;
}

function FlagsTab({ data }: { data: SettingsData }) {
  return <>
    <Card title="Feature flags" accent="#F07D1A">
      <Table head={["Flag", "Countries", "State", "Rollout", "Updated"]}>
        {data.flags.map((f) => <FlagRow key={`${f.key}-${f.enabled}-${f.rollout}-${f.updated}`} f={f} />)}
      </Table>
      <p className="muted small" style={{ marginBottom: 0 }}>Rollout is a stable hash of the user, so 50% means the same people keep the feature rather than it flickering between launches. The symptom router stays off until a named vet approves it — that&apos;s a clinical decision wearing a toggle, so treat it like one. Every flip is audited with before and after.</p>
    </Card>
    <div style={{ height: 16 }} />
    <Grid cols={2}>
      <Card title="Announcements" accent="#EF7FA6">
        {data.announcements.length === 0 ? <Empty text="No announcements scheduled." /> :
          data.announcements.map((a) => <div className="alert-row" key={a.id}>
            <span className="sev" style={{ background: a.status === "live" ? "#3FA45B" : a.status === "scheduled" ? "#E8B33C" : "#E3D7C4" }} />
            <div style={{ minWidth: 0 }}>
              <div className="row"><b>{a.title}</b><Pill tone={toneFor(a.status)}>{a.status}</Pill>
                {a.countries.map((c) => <Pill key={c} tone="teal">{c}</Pill>)}</div>
              <div className="small" style={{ marginTop: 3 }}>{a.body}</div>
              <div className="muted small">{fmtDate(a.starts)} → {fmtDate(a.ends)}</div>
            </div>
          </div>)}
        <p className="muted small" style={{ marginBottom: 0, marginTop: 10 }}>In-app only, country-scoped, and they expire on their own. Announcements are written and scheduled with the rest of the app copy in Content; this is the read-only view next to the flags they usually accompany.</p>
      </Card>

      <Card title="Maintenance mode & minimum version" accent="#D64545">
        <div className="stat-list">
          <div><span>Maintenance mode</span><b>{data.maintenance.enabled ? "On" : "Off"}</b></div>
          <div><span>Minimum app version</span><b>{data.maintenance.minVersion}</b></div>
        </div>
        {data.maintenance.enabled && <div style={{ marginTop: 12 }}><Notice tone="red"><b>Users are seeing the maintenance screen.</b>{data.maintenance.message ? ` Message: “${data.maintenance.message}”` : " No message was set, which is worth fixing before anything else."}</Notice></div>}
        <p className="small" style={{ marginTop: 12 }}>These are read-only here, and the repository exposes no write for them yet — so this card won&apos;t pretend otherwise with a toggle that saves nothing. The right home for both is the published app config in Content (the minimum version already lives there): versioned, attributable and rollback-able, instead of a switch someone can hit at 2am with no trace.</p>
        <p className="muted small" style={{ marginBottom: 0 }}>Before raising the minimum version, check Operations → App versions in the wild. A forced upgrade locks out the tail, and the tail includes people whose pet has a dose due tonight. Records are never locked and reminders stay free whatever this says — the database refuses a config that tries.</p>
      </Card>
    </Grid>
  </>;
}

/* ---------------------------------------------------------- security --- */
const SECURITY: { title: string; tone: string; body: string }[] = [
  { title: "Allowlist + TOTP (aal2)", tone: "#F07D1A", body: "Being an admin is a row on an allowlist, and it isn't enough on its own. Every admin call checks that the session reached aal2 — password plus a TOTP code — so a stolen password or an old session gets nothing." },
  { title: "No direct access to pets or medical data", tone: "#8B7CF6", body: "Admins have no grants on the pets, profiles or medical tables at all. The panel reads permission-checked metadata views: counts, species, a masked microchip. There is no query an admin can write that returns a medication list." },
  { title: "Break-glass, when support truly needs it", tone: "#EF7FA6", body: "One pet, a written reason, four hours at most, read-only. The grant and every read are audited, and the count sits on the Privacy page where a quiet climb would be noticed." },
  { title: "Append-only audit log", tone: "#1FA8A0", body: "Nobody holds update or delete on the audit table — not support, not the owner, not this panel. That's why you'll never find an edit button for it: the capability doesn't exist to expose." },
  { title: "Anon key only, never service-role", tone: "#3FA45B", body: "The browser holds the anon key plus your own TOTP-verified session, and row-level security does the rest. The service-role key bypasses every rule above, so it never comes near a browser, a build or a screenshot." },
  { title: "No impersonation", tone: "#E8B33C", body: "There's no “view as user” here and there won't be. Support works from metadata, tickets and break-glass — all of which leave a trail — rather than from inside someone's account." },
  { title: "No session replay", tone: "#D64545", body: "Analytics is consent-gated events with no medical text, on PostHog EU. Recording screens that show a pet's conditions and medications isn't a trade worth making for a funnel chart." },
  { title: "Public doors go through the gateway", tone: "#5B8DEF", body: "Direct anonymous table access is revoked. QR tags, sitter links, the waitlist and OTP all pass a rate-limited gateway that hashes IPs and honours revocations immediately." },
];

function SecurityTab({ data }: { data: SettingsData }) {
  const missingMfa = data.admins.filter((a) => a.active && !a.mfa);
  return <>
    {missingMfa.length > 0 && <Notice tone="amber"><b>{missingMfa.length} active admin{missingMfa.length === 1 ? "" : "s"} without TOTP enrolled:</b> {missingMfa.map((a) => a.email).join(", ")}. They can&apos;t reach aal2, so the panel won&apos;t serve them anything — but chase the enrolment rather than leaving the row sitting there.</Notice>}
    <Grid cols={2}>
      {SECURITY.map((s) => <Card key={s.title} title={s.title} accent={s.tone}>
        <p className="small" style={{ margin: 0 }}>{s.body}</p>
      </Card>)}
    </Grid>
    <Card title="The honest caveat" accent="#8A7B6B">
      <p className="small" style={{ margin: 0 }}>All of this is enforced in the tested schema and covered by the local Postgres test suite — owner, family, stranger and anon. What it hasn&apos;t had yet is a live Supabase project to prove it against: OTP, uploads, cron and push are still unproven end to end. Treat this page as the design that passed its tests, not as a claim about a production system that doesn&apos;t exist yet.</p>
    </Card>
  </>;
}

export default function SettingsPage() {
  const [tab, setTab] = useState<Tab>("admins");
  const { data, loading, error } = useQuery(qk("settings"), () => repo().settings());

  return <Page title="Settings"
    sub="Who can get in, what they've done, what the app shows, and why the walls are where they are.">
    <Tabs<Tab> value={tab} onChange={setTab} tabs={[
      { key: "admins", label: "Admins & roles" },
      { key: "audit", label: "Audit log" },
      { key: "flags", label: "Feature flags & announcements" },
      { key: "security", label: "Security" },
    ]} />
    {tab === "audit" ? <AuditTab />
      : loading || error || !data ? <Loading error={error} />
      : tab === "admins" ? <AdminsTab data={data} />
      : tab === "flags" ? <FlagsTab data={data} />
      : <SecurityTab data={data} />}
  </Page>;
}

function InviteButton({ existing }: { existing: string[] }) {
  const [open, setOpen] = useState(false);
  return <>
    <p className="small" style={{ marginTop: 0 }}>An invite is just an allowlist row — no password, no self-signup. They set their own credentials and enrol their own authenticator before the panel serves them anything.</p>
    <button className="btn primary" onClick={() => setOpen(true)}>Invite an admin…</button>
    {open && <Modal title="Invite an admin" onClose={() => setOpen(false)}><InviteForm existing={existing} /></Modal>}
  </>;
}
