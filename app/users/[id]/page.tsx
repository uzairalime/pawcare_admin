"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Bars, Card, Empty, Grid, Loading, Modal, Notice, Page, Pill, ReasonButton, Table, Tabs, toast,
  daysUntil, fmtDate, toneFor,
} from "@/components/ui";
import { invalidate, qk, useQuery } from "@/lib/cache";
import { repo } from "@/lib/repository";
import { countryLabel } from "@/lib/global";
import type { PetMetadata, PetSensitive, UserDetail } from "@/lib/types";
import { AccountStateModal, ScheduleDeletionModal, StatusPill } from "@/components/moderation";
import { STATUS_BLURB, reasonLabel } from "@/lib/moderation";
import { VACCINE_SOURCE_LABEL, type VaccineDateSource } from "@/lib/vaccines";

const VACCINE_SOURCE_TONE: Record<VaccineDateSource, string> = {
  vet_card: "green", country_schedule: "teal", general_guidance: "amber",
  owner_record: "lilac", no_date: "red",
};

const AVATAR_COLORS = ["#F07D1A", "#8B7CF6", "#1FA8A0", "#EF7FA6", "#3FA45B", "#E8B33C", "#5B8DEF"];
function avatarColor(name: string): string {
  let h = 0; for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
const initials = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";

type PetTab = "profile" | "health" | "activity" | "support";

function dueLabel(d: string | null): string {
  if (!d) return "Nothing due";
  const n = daysUntil(d);
  return n < 0 ? `Overdue by ${Math.abs(n)}d (${fmtDate(d)})` : n === 0 ? `Due today (${fmtDate(d)})` : `Due in ${n}d (${fmtDate(d)})`;
}

/** Live countdown for a break-glass grant; calls onExpire when the clock runs out. */
function Countdown({ expiresAt, onExpire }: { expiresAt: string; onExpire: () => void }) {
  const [left, setLeft] = useState(() => Date.parse(expiresAt) - Date.now());
  useEffect(() => {
    const t = setInterval(() => {
      const ms = Date.parse(expiresAt) - Date.now();
      setLeft(ms);
      if (ms <= 0) { clearInterval(t); onExpire(); }
    }, 1000);
    return () => clearInterval(t);
    // onExpire is stable enough for this purpose; the grant id is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expiresAt]);
  if (left <= 0) return <b>expired</b>;
  const s = Math.floor(left / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return <b>{h}h {String(m).padStart(2, "0")}m {String(sec).padStart(2, "0")}s</b>;
}

function SensitivePanel({ pet, grant, onRevoke, onExpire }: {
  pet: PetMetadata; grant: PetSensitive; onRevoke: () => Promise<void>; onExpire: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <div>
      <Notice tone="red">
        🔓 <b>Break-glass is open for {pet.name} only</b> — it closes by itself in{" "}
        <Countdown expiresAt={grant.expiresAt} onExpire={onExpire} /> (grant {grant.grantId}).
        The grant and every read under it are in the append-only audit log, with your reason
        attached. Every other pet on this account stays locked; opening one pet never opens
        the household. This data lives in this page’s memory only — it isn’t cached, so leaving
        the page drops it.
        <div className="row" style={{ marginTop: 10 }}>
          <button className="btn small danger" disabled={busy} onClick={async () => {
            setBusy(true); try { await onRevoke(); } finally { setBusy(false); }
          }}>{busy ? "Revoking…" : "Revoke now"}</button>
        </div>
      </Notice>

      <div className="stat-list">
        <div><span>Full microchip</span><b style={{ fontSize: 15 }}>{grant.microchipFull}</b></div>
        <div><span>Photos on file</span><b>{grant.photos}</b></div>
        <div><span>Conditions</span><b style={{ fontSize: 15 }}>{grant.conditions.join(", ") || "None recorded"}</b></div>
        <div><span>Allergies</span><b style={{ fontSize: 15 }}>{grant.allergies.join(", ") || "None recorded"}</b></div>
      </div>

      <h3>Medications</h3>
      {grant.medications.length === 0 ? <Empty text="No current medications." /> : (
        <Table head={["Medication", "Dose", "Schedule", "Since"]}>
          {grant.medications.map((m) => (
            <tr key={m.name}><td><b>{m.name}</b></td><td>{m.dose}</td><td>{m.schedule}</td><td>{fmtDate(m.since)}</td></tr>
          ))}
        </Table>
      )}

      <h3>Vaccines and parasite cover</h3>
      <p className="muted small" style={{ marginTop: 0 }}>
        Read-only, like everything under this grant — there&apos;s no admin path that
        edits an owner&apos;s medical record, and there shouldn&apos;t be. The pill says
        where each reminder date came from, because a date PawCare suggested
        isn&apos;t a date a vet wrote.
      </p>
      {(grant.vaccines ?? []).length === 0 ? <Empty text="No vaccine records for this pet." /> : (
        <Table head={["Record", "Given", "Next due", "Date came from", "Card"]}>
          {(grant.vaccines ?? []).map((v, i) => (
            <tr key={`${v.name}-${i}`} style={v.superseded ? { opacity: 0.55 } : undefined}>
              <td>
                <b>{v.name}</b>
                {v.coversText && <div className="muted small">{v.coversText}</div>}
                <div className="row" style={{ marginTop: 4 }}>
                  <Pill tone="neutral">{v.fromCatalogue ? "Catalogue" : "Freehand"}</Pill>
                  {v.superseded && <Pill tone="neutral">Superseded by a booster</Pill>}
                </div>
              </td>
              <td>{v.dateGiven ? fmtDate(v.dateGiven) : "—"}</td>
              <td>{v.nextDue ? fmtDate(v.nextDue) : <span className="muted small">No date recorded</span>}</td>
              <td>
                <Pill tone={VACCINE_SOURCE_TONE[v.source]}>{VACCINE_SOURCE_LABEL[v.source]}</Pill>
                {v.sourceUrl && (
                  <div className="small" style={{ marginTop: 4 }}>
                    <a href={v.sourceUrl} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>Checked source</a>
                  </div>
                )}
              </td>
              <td>{v.cardAttached ? "Attached" : <span className="muted small">Not attached</span>}</td>
            </tr>
          ))}
        </Table>
      )}

      <h3>Doctor</h3>
      {grant.doctor ? (
        <p style={{ margin: 0 }}>
          <b>{grant.doctor.name}</b> · {grant.doctor.clinic} · {grant.doctor.phone}
          {(grant.doctor.education || grant.doctor.experience) && (
            <><br /><span className="muted small">{[grant.doctor.education, grant.doctor.experience].filter(Boolean).join(" · ")}</span></>
          )}
        </p>
      ) : <Empty text="No doctor added for this pet." />}

      <h3>Documents</h3>
      {grant.documents.length === 0 ? <Empty text="No documents uploaded." /> : (
        <Table head={["Document", "Kind", "Uploaded"]}>
          {grant.documents.map((d) => (
            <tr key={d.name}><td>{d.name}</td><td><Pill tone="teal">{d.kind}</Pill></td><td>{fmtDate(d.uploaded)}</td></tr>
          ))}
        </Table>
      )}

      {grant.notes && <><h3>Owner notes</h3><p className="muted" style={{ margin: 0 }}>{grant.notes}</p></>}
    </div>
  );
}

function PetDetail({ pet, detail, grant, setGrant, clearGrant }: {
  pet: PetMetadata; detail: UserDetail; grant: PetSensitive | undefined;
  setGrant: (g: PetSensitive) => void; clearGrant: (petId: string) => void;
}) {
  const [tab, setTab] = useState<PetTab>("profile");
  const c = pet.counts;
  return (
    <Card title={`${pet.species === "dog" ? "🐶" : "🐱"} ${pet.name} — ${pet.breed}`}
      accent={pet.species === "dog" ? "#F07D1A" : "#8B7CF6"}>
      <Tabs value={tab} onChange={setTab} tabs={[
        { key: "profile", label: "Profile" }, { key: "health", label: "Health" },
        { key: "activity", label: "Activity" }, { key: "support", label: "Support" },
      ]} />

      {tab === "profile" && (<>
        <div className="stat-list">
          <div><span>Species</span><b style={{ fontSize: 16 }}>{pet.species === "dog" ? "Dog" : "Cat"}</b></div>
          <div><span>Breed</span><b style={{ fontSize: 16 }}>{pet.breed}</b></div>
          <div><span>Sex</span><b style={{ fontSize: 16 }}>{pet.sex}</b></div>
          <div><span>Born</span><b style={{ fontSize: 16 }}>{fmtDate(pet.born)}</b></div>
          <div><span>Neutered</span><b style={{ fontSize: 16 }}>{pet.neutered ? "Yes" : "No"}</b></div>
          <div><span>Microchip</span><b style={{ fontSize: 16 }}>{grant ? grant.microchipFull : pet.microchipMasked}</b></div>
          <div><span>Added to PawCare</span><b style={{ fontSize: 16 }}>{fmtDate(pet.createdAt)}</b></div>
          <div><span>Next due</span><b style={{ fontSize: 16 }}>{dueLabel(pet.nextDue)}</b></div>
          <div><span>Colour</span><b style={{ fontSize: 16 }}>{pet.colour ?? "—"}</b></div>
          <div><span>Weight</span><b style={{ fontSize: 16 }}>{pet.weightKg != null ? `${pet.weightKg} kg` : "—"}</b></div>
          <div><span>Gotcha day</span><b style={{ fontSize: 16 }}>{pet.gotcha ? fmtDate(pet.gotcha) : "—"}</b></div>
        </div>
        <h3>Photos {grant ? "" : "🔒"}</h3>
        {grant ? <div className="photo-tiles">{Array.from({ length: Math.min(8, Math.max(1, c.photos)) }, (_, i) => (
          <div className="photo-tile" key={i} style={{ background: [`linear-gradient(135deg,#f4a261,#e2620f)`,`linear-gradient(135deg,#cbb8e8,#7a5aa6)`,`linear-gradient(135deg,#7fd1c8,#0f766e)`,`linear-gradient(135deg,#f2b8cf,#c2497a)`][i % 4] }}>{pet.species === "dog" ? "🐶" : "🐱"}</div>))}</div>
        : <div className="locked"><b>🔒 {c.photos} photos, locked.</b><p className="muted small" style={{ margin: "6px 0 0" }}>Photos are the owner&apos;s, not support material. Break-glass on the Health tab opens them for 30 minutes with a reason — and the owner is notified.</p></div>}
      </>)}

      {tab === "health" && (
        <>
          <p className="muted small" style={{ margin: "0 0 12px" }}>
            Counts are all an admin gets by default — enough to answer “did their vaccine record
            save?” without reading anyone’s medical history.
          </p>
          <div className="stat-list" style={{ marginBottom: 16 }}>
            <div><span>Vaccines</span><b>{c.vaccines}</b></div>
            <div><span>Medications</span><b>{c.medications}</b></div>
            <div><span>Vet visits</span><b>{c.visits}</b></div>
            <div><span>Documents</span><b>{c.documents}</b></div>
            <div><span>Photos</span><b>{c.photos}</b></div>
            <div><span>Care logs</span><b>{c.logs}</b></div>
            <div><span>Next due</span><b style={{ fontSize: 15 }}>{dueLabel(pet.nextDue)}</b></div>
          </div>

          {grant ? (
            <SensitivePanel pet={pet} grant={grant}
              onExpire={() => clearGrant(pet.id)}
              onRevoke={async () => { await repo().revokeBreakGlass(grant.grantId); clearGrant(pet.id); invalidate("audit"); invalidate("privacy"); }} />
          ) : (
            <div className="locked">
              <b>🔒 Locked: medication names, conditions, allergies, doctor, documents, photos and the full microchip.</b>
              <p className="muted small" style={{ margin: "8px 0 12px" }}>
                Break-glass opens this one pet, read-only, for 30 minutes (the schema allows up to four hours; 30 is the house default). It needs a real
                reason, and the grant plus every read under it go in the append-only audit log —
                there’s no quiet way to look. Other pets on this account stay locked unless you
                open each one separately, with its own reason.
              </p>
              <BreakGlassButton pet={pet} onGrant={(g) => { setGrant(g); invalidate("audit"); invalidate("privacy"); }} />
            </div>
          )}
        </>
      )}

      {tab === "activity" && (
        <>
          <div className="stat-list" style={{ marginBottom: 16 }}>
            <div><span>Care logs, all time</span><b>{c.logs}</b></div>
            <div><span>Vet visits</span><b>{c.visits}</b></div>
            <div><span>Photos</span><b>{c.photos}</b></div>
            <div><span>Next due</span><b style={{ fontSize: 15 }}>{dueLabel(pet.nextDue)}</b></div>
          </div>
          <h3 style={{ marginTop: 0 }}>Recent logs</h3>
          {(pet.recentLogs ?? []).length === 0 ? <Empty text="No recent logs for this pet." /> : (pet.recentLogs ?? []).map((l, i) => (
            <div className="alert-row" key={i}><span className="sev" style={{ background: "#F07D1A" }} />
              <div><b>{l.kind}</b> <span className="muted small">· {fmtDate(l.at)}</span><div className="muted small">{l.detail}</div></div></div>))}
          <div className="stat-list" style={{ margin: "14px 0" }}>
            <div><span>Travel</span><b style={{ fontSize: 13.5 }}>{pet.travel ?? "—"}</b></div>
            <div><span>QR tag</span><b style={{ fontSize: 13.5 }}>{pet.qrStatus ?? "—"}</b></div>
            <div><span>Sitter handover</span><b style={{ fontSize: 13.5 }}>{pet.sitter ?? "—"}</b></div>
          </div>
          <p className="muted small" style={{ margin: "0 0 10px" }}>
            Account-level activity below — the admin views don’t break care logs down by pet, and
            inventing a per-pet split would be worse than saying so.
          </p>
          <Bars data={detail.activity} color={pet.species === "dog" ? "#F07D1A" : "#8B7CF6"} height={110} />
        </>
      )}

      {tab === "support" && (
        detail.tickets.length === 0
          ? <Empty text={`No support tickets from this owner — nothing on file mentions ${pet.name}.`} />
          : <>
              <p className="muted small" style={{ margin: "0 0 10px" }}>
                Tickets belong to the account, not the pet, so this is the owner’s full history.
              </p>
              <Table head={["Subject", "Status", "Priority", "Opened"]}>
                {detail.tickets.map((t) => (
                  <tr key={t.id}>
                    <td><Link href="/support">{t.subject}</Link></td>
                    <td><Pill tone={toneFor(t.status)}>{t.status}</Pill></td>
                    <td><Pill tone={toneFor(t.priority)}>{t.priority}</Pill></td>
                    <td>{fmtDate(t.createdAt)}</td>
                  </tr>
                ))}
              </Table>
            </>
      )}
    </Card>
  );
}

export default function UserDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data, loading, error } = useQuery(qk("user", { id }), () => repo().user(id));
  const [petId, setPetId] = useState<string | null>(null);
  // Break-glass grants: component state only, keyed by pet. Never the query cache.
  const [grants, setGrants] = useState<Record<string, PetSensitive>>({});
  const [note, setNote] = useState("");
  const [noteBusy, setNoteBusy] = useState(false);
  const [noteErr, setNoteErr] = useState("");
  const [modal, setModal] = useState<null | "grant" | "trial" | "state" | "delete">(null);

  // A different account means a clean slate — grants don’t follow you around.
  useEffect(() => { setGrants({}); setPetId(null); }, [id]);

  if (loading) return <Page title="User"><Loading error={error} /></Page>;
  if (!data) return (
    <Page title="User not found">
      {error ? <Loading error={error} /> : <Empty text="There’s no account with this id — it may have been erased under a data request." />}
      <p style={{ marginTop: 14 }}><Link className="btn small" href="/users">← Back to users</Link></p>
    </Page>
  );

  const u = data.user;
  const pet = data.pets.find((p) => p.id === petId) ?? data.pets[0] ?? null;
  const refreshAccount = () => { invalidate("user|"); invalidate("users"); invalidate("audit"); };

  return (
    <Page title={u.name}
      sub={`${u.email} · ${countryLabel(u.country)} · signed up ${fmtDate(u.signedUp)} · last active ${fmtDate(u.lastActive)}`}
      actions={<Link className="btn small" href="/users">← All users</Link>}>

      <Card>
        <div className="row" style={{ gap: 14 }}>
          <span className="avatar" style={{ background: avatarColor(u.name), width: 54, height: 54, fontSize: 19 }}>{initials(u.name)}</span>
          <div style={{ flex: 1, minWidth: 200 }}>
            <div className="row">
              <Pill tone={toneFor(u.plan)}>{u.plan}</Pill>
              <StatusPill status={u.status} scope={u.restrictionScope} until={u.statusUntil} />
              {u.tags.map((t) => <Pill key={t} tone="lilac">{t}</Pill>)}
            </div>
            <p className="muted small" style={{ margin: "6px 0 0" }}>
              {u.pets} {u.pets === 1 ? "pet" : "pets"} · {u.devices} {u.devices === 1 ? "device" : "devices"} ·{" "}
              {u.householdSize > 1 ? `household of ${u.householdSize}` : "solo owner"}
            </p>
          </div>
        </div>
        {u.status !== "active" && <Notice tone={u.status === "secured" ? "lilac" : "amber"}>
          <b>{STATUS_BLURB[u.status]}</b>
          {u.statusReasonCode && <> Reason: {reasonLabel(u.statusReasonCode)}.</>}
          {u.statusChangedAt && <> Since {fmtDate(u.statusChangedAt)}.</>}
          {u.statusUntil ? <> It lifts itself on {fmtDate(u.statusUntil)}.</>
            : u.status === "suspended" ? <> No end date, so it won&apos;t lift until a person lifts it.</> : null}
          {" "}Records and export stay open, and family keep full care access to shared pets.
          {u.statusNote && <><br /><span className="small"><b>Internal note:</b> {u.statusNote}</span></>}
          {!u.statusNote && <><br /><span className="muted small">The internal note is trust readers only, so it isn&apos;t shown to your role.</span></>}
        </Notice>}
        <h3>Account actions</h3>
        <p className="muted small" style={{ margin: "0 0 10px" }}>
          Every one of these needs a reason, because the database refuses reason-less admin
          writes and files each one in the append-only audit log.
        </p>
        <div className="row" style={{ alignItems: "flex-start" }}>
          <button className="btn small primary" onClick={() => setModal("grant")}>Grant Premium</button>
          <button className="btn small" onClick={() => setModal("trial")}>Extend trial</button>
          <button className="btn small" onClick={() => setModal("state")}>Change account state</button>
          <button className="btn small danger" onClick={() => setModal("delete")}>Schedule deletion…</button>
          <ReasonButton label="Force sign-out" danger title={`Sign ${u.name} out everywhere?`}
            onConfirm={async (r) => { await repo().accountAction(u.id, "force_sign_out", r); invalidate("audit"); }} />
          <ReasonButton label="Resend sign-in code" title={`Resend the one-time code to ${u.email}?`}
            onConfirm={async (r) => { await repo().accountAction(u.id, "resend_otp", r); invalidate("audit"); }} />
        </div>
      </Card>
      <div style={{ height: 16 }} />

      <Grid cols={2}>
        <Card title="Account" accent="#0f766e">
          <div className="kv">
            <span>Name</span><b>{u.name}</b><span>Email</span><span style={{ color: "var(--ink)", fontWeight: 400 }}>{u.email}</span>
            <span>Country</span><span style={{ color: "var(--ink)", fontWeight: 400 }}>{countryLabel(u.country)}</span>
            <span>Signed up</span><span style={{ color: "var(--ink)", fontWeight: 400 }}>{fmtDate(u.signedUp)}</span>
            <span>Last active</span><span style={{ color: "var(--ink)", fontWeight: 400 }}>{fmtDate(u.lastActive)}</span>
            <span>Plan</span><span><Pill tone={toneFor(u.plan)}>{u.plan}</Pill></span>
            <span>Status</span><span><StatusPill status={u.status} scope={u.restrictionScope} until={u.statusUntil} /></span>
            <span>Household</span><span style={{ color: "var(--ink)", fontWeight: 400 }}>{u.householdSize > 1 ? `${u.householdSize} people` : "Solo owner"}</span>
            <span>Devices</span><span style={{ color: "var(--ink)", fontWeight: 400 }}>{u.devices}</span>
            <span>User id</span><code className="small">{u.id}</code>
          </div>
        </Card>
        <Card title="Subscription" accent="#E8B33C">
          {data.subscription ? <div className="kv">
            <span>Plan</span><b>{data.subscription.plan}</b>
            <span>Store</span><span style={{ color: "var(--ink)", fontWeight: 400 }}>{data.subscription.store}</span>
            <span>Status</span><span><Pill tone={toneFor(data.subscription.status)}>{data.subscription.status}</Pill></span>
            <span>Started</span><span style={{ color: "var(--ink)", fontWeight: 400 }}>{fmtDate(data.subscription.started)}</span>
            <span>Renews / ends</span><span style={{ color: "var(--ink)", fontWeight: 400 }}>{data.subscription.renews ? fmtDate(data.subscription.renews) : "No renewal — lifetime"}</span>
          </div> : <Empty text="Free plan — 2 pets, reminders included, records never locked. Grant Premium above if support owes them one." />}
          <h3>Data requests</h3>
          {data.dataRequests.length === 0 ? <p className="muted small" style={{ margin: 0 }}>None on file. Access, export and erasure requests for this person would appear here with their legal deadline.</p>
            : data.dataRequests.map((r) => <div className="alert-row" key={r.id}><span className="sev" style={{ background: "#EF7FA6" }} />
                <div><b>{r.type}</b> <Pill tone={toneFor(r.status)}>{r.status.replaceAll("_", " ")}</Pill>
                <div className="muted small">Received {fmtDate(r.received)} · due {fmtDate(r.due)} — manage it in <Link href="/privacy" style={{ fontWeight: 700, color: "#B85E08" }}>Privacy</Link></div></div></div>)}
        </Card>
      </Grid>

      <h2 style={{ marginBottom: 12 }}><span className="dot" style={{ background: "#F07D1A" }} />Pets</h2>
      {data.pets.length === 0 ? <Empty text="No pets yet — this owner signed up but hasn’t added one, which is the single biggest activation drop-off." /> : (
        <>
          <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(270px,1fr))" }}>
            {data.pets.map((p) => (
              <button key={p.id} className={`pet-chip${pet?.id === p.id ? " on" : ""}`} onClick={() => setPetId(p.id)}>
                <span className="avatar" style={{
                  background: p.species === "dog" ? "var(--orange-soft)" : "var(--lilac-soft)",
                  width: 48, height: 48, fontSize: 24,
                }}>{p.species === "dog" ? "🐶" : "🐱"}</span>
                <span style={{ minWidth: 0 }}>
                  <b>{p.name}</b> <span className="muted small">{p.breed}</span>
                  {grants[p.id] && <> <Pill tone="red">🔓 open</Pill></>}
                  <br />
                  <span className="muted small">
                    Chip {grants[p.id] ? grants[p.id].microchipFull : p.microchipMasked}<br />
                    {p.counts.vaccines} vaccines · {p.counts.medications} meds · {p.counts.documents} docs · {p.counts.logs} logs
                  </span>
                </span>
              </button>
            ))}
          </div>
          {pet && (
            <PetDetail key={pet.id} pet={pet} detail={data} grant={grants[pet.id]}
              setGrant={(g) => setGrants((prev) => ({ ...prev, [g.petId]: g }))}
              clearGrant={(pid) => setGrants((prev) => { const n = { ...prev }; delete n[pid]; return n; })} />
          )}
          <div style={{ height: 16 }} />
        </>
      )}

      <Grid cols={2}>
        <Card title="Household" accent="#8B7CF6">
          {data.household.length === 0
            ? <Empty text="Solo owner — nobody else has access to these pets." />
            : <Table head={["Person", "Role", "Pets"]}>
                {data.household.map((h) => (
                  <tr key={h.email}>
                    <td><b>{h.name}</b><br /><span className="muted small">{h.email}</span></td>
                    <td><Pill tone="lilac">{h.role}</Pill></td>
                    <td>{h.pets.join(", ")}</td>
                  </tr>
                ))}
              </Table>}
        </Card>
        <Card title="Devices" accent="#1FA8A0">
          {data.devices.length === 0
            ? <Empty text="No registered device — push reminders can’t reach this owner." />
            : <Table head={["Device", "App", "Last seen", "Push"]}>
                {data.devices.map((d, i) => (
                  <tr key={`${d.model}-${i}`}>
                    <td><b>{d.model}</b><br /><span className="muted small">{d.platform}</span></td>
                    <td>{d.appVersion}</td>
                    <td>{fmtDate(d.lastSeen)}</td>
                    <td><Pill tone={d.push === "ok" ? "green" : d.push === "off" ? "neutral" : "red"}>
                      {d.push === "ok" ? "ok" : d.push === "off" ? "off" : "token error"}
                    </Pill></td>
                  </tr>
                ))}
              </Table>}
          <p className="muted small" style={{ marginBottom: 0 }}>
            Push health only — tokens themselves aren’t exposed by any admin view, on purpose.
          </p>
        </Card>
      </Grid>

      <Grid cols={2}>
        <Card title="Activity" accent="#F07D1A">
          <p className="muted small" style={{ margin: "-6px 0 12px" }}>Care actions on this account over time.</p>
          <Bars data={data.activity} color="#F07D1A" height={120} />
        </Card>
        <Card title="Consents" accent="#3FA45B">
          {data.consents.length === 0 ? <Empty text="No consent records." /> : (
            <Table head={["Consent", "State", "When", "Policy"]}>
              {data.consents.map((c) => (
                <tr key={c.kind}>
                  <td>{c.kind}</td>
                  <td><Pill tone={c.granted ? "green" : "neutral"}>{c.granted ? "granted" : "not granted"}</Pill></td>
                  <td>{fmtDate(c.at)}</td>
                  <td>{c.policyVersion}</td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </Grid>

      <Card title="Support notes" accent="#EF7FA6">
        <p className="muted small" style={{ margin: "-6px 0 12px" }}>
          Internal only — these never appear in the owner’s app, so write them for a colleague, but write them as if they could one day be read back.
        </p>
        <div className="row" style={{ alignItems: "flex-start", marginBottom: 14 }}>
          <textarea rows={2} style={{ flex: 1, minWidth: 260 }} value={note}
            placeholder="Add a note for the next person who opens this account…"
            onChange={(e) => setNote(e.target.value)} aria-label="New support note" />
          <button className="btn primary" disabled={noteBusy || note.trim().length < 2} onClick={async () => {
            setNoteBusy(true); setNoteErr("");
            try { await repo().addSupportNote(u.id, note.trim()); setNote(""); invalidate("user|"); }
            catch (e) { setNoteErr(e instanceof Error ? e.message : String(e)); }
            finally { setNoteBusy(false); }
          }}>{noteBusy ? "Saving…" : "Add note"}</button>
        </div>
        {noteErr && <p className="err">{noteErr}</p>}
        {data.notes.length === 0 ? <Empty text="No notes yet." /> : data.notes.map((n) => (
          <div className="alert-row" key={n.id}>
            <span className="avatar" style={{ background: avatarColor(n.author), width: 32, height: 32, fontSize: 12 }}>{initials(n.author)}</span>
            <div>
              <b>{n.author}</b> <span className="muted small">· {fmtDate(n.at)}</span>
              <p style={{ margin: "2px 0 0" }}>{n.body}</p>
            </div>
          </div>
        ))}
        {data.tickets.length > 0 && (
          <>
            <h3>Tickets from this owner</h3>
            <Table head={["Subject", "Status", "Priority", "Opened"]}>
              {data.tickets.map((t) => (
                <tr key={t.id}>
                  <td><Link href="/support">{t.subject}</Link></td>
                  <td><Pill tone={toneFor(t.status)}>{t.status}</Pill></td>
                  <td><Pill tone={toneFor(t.priority)}>{t.priority}</Pill></td>
                  <td>{fmtDate(t.createdAt)}</td>
                </tr>
              ))}
            </Table>
          </>
        )}
      </Card>
      {modal === "grant" && <GrantModal name={u.name} onClose={() => setModal(null)} onDone={async (d, r) => { await repo().grantPremium(u.id, d, r); refreshAccount(); invalidate("subscriptions"); toast("Premium granted", `${u.name} · ${d}. The reason is in the audit log.`); }} />}
      {modal === "trial" && <TrialModal name={u.name} onClose={() => setModal(null)} onDone={async (d, r) => { await repo().extendTrial(u.id, d, r); refreshAccount(); invalidate("subscriptions"); toast("Trial extended", `${u.name} · +${d} days.`); }} />}
      {modal === "state" && <AccountStateModal userId={u.id} name={u.name} current={u.status} onClose={() => setModal(null)} />}
      {modal === "delete" && <ScheduleDeletionModal userId={u.id} name={u.name} email={u.email} onClose={() => setModal(null)} />}
    </Page>
  );
}

function ModalForm({ onClose, submit, label, danger, disabled }: { onClose: () => void; submit: () => Promise<void>; label: string; danger?: boolean; disabled?: boolean }) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  return <>
    {err && <p className="err">{err}</p>}
    <div className="row" style={{ marginTop: 14 }}>
      <button className="btn primary" style={danger ? { background: "var(--red)", borderColor: "var(--red)" } : undefined}
        disabled={busy || disabled} onClick={async () => { setBusy(true); setErr(""); try { await submit(); onClose(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); } }}>
        {busy ? "Working…" : label}</button>
      <button className="btn" onClick={onClose}>Cancel</button>
    </div></>;
}
function GrantModal({ name, onClose, onDone }: { name: string; onClose: () => void; onDone: (d: string, r: string) => Promise<void> }) {
  const [duration, setDuration] = useState("3 months"); const [reason, setReason] = useState("");
  return <Modal title={`Grant Premium to ${name}`} onClose={onClose}>
    <div className="field"><label>Duration</label>
      <div className="row">{["1 month", "3 months", "12 months", "Lifetime"].map((d) => (
        <button key={d} className={`btn small${duration === d ? " primary" : ""}`} onClick={() => setDuration(d)}>{d}</button>))}</div></div>
    <div className="field"><label>Reason (required — audited)</label>
      <textarea rows={3} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Pilot thank-you, apology for a reminder bug…" /></div>
    <p className="muted small">A grant never charges the owner and never touches their store subscription. Reminders and records carry on either way.</p>
    <ModalForm onClose={onClose} label={`Grant ${duration}`} disabled={reason.trim().length < 4} submit={() => onDone(duration, reason.trim())} />
  </Modal>;
}
function TrialModal({ name, onClose, onDone }: { name: string; onClose: () => void; onDone: (d: number, r: string) => Promise<void> }) {
  const [days, setDays] = useState(14); const [reason, setReason] = useState("");
  return <Modal title={`Extend ${name}'s trial`} onClose={onClose}>
    <div className="field"><label>Extra days</label>
      <div className="row">{[7, 14, 30].map((d) => <button key={d} className={`btn small${days === d ? " primary" : ""}`} onClick={() => setDays(d)}>+{d} days</button>)}</div></div>
    <div className="field"><label>Reason (required — audited)</label>
      <textarea rows={3} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} /></div>
    <p className="muted small">Store trials still convert or lapse in the store — this is a PawCare grant on top, so nobody gets charged by surprise.</p>
    <ModalForm onClose={onClose} label={`Extend by ${days} days`} disabled={reason.trim().length < 4} submit={() => onDone(days, reason.trim())} />
  </Modal>;
}
function BreakGlassButton({ pet, onGrant }: { pet: PetMetadata; onGrant: (g: PetSensitive) => void }) {
  const [open, setOpen] = useState(false); const [reason, setReason] = useState(""); const [ticket, setTicket] = useState("");
  return <>
    <button className="btn small danger" onClick={() => setOpen(true)}>🔓 Break glass for {pet.name}</button>
    {open && <Modal title={`Break glass — ${pet.name}`} onClose={() => setOpen(false)}>
      <Notice tone="red"><b>30 minutes, this pet only, read-only.</b> The owner is notified that support opened {pet.name}&apos;s record, and the grant plus every read go in the append-only audit log with your reason. There&apos;s no quiet way to look.</Notice>
      <div className="field"><label>Why do you need {pet.name}&apos;s medical data? (at least 8 characters)</label>
        <textarea rows={3} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Owner reports the vaccine record looks duplicated…" />
        {reason.trim().length > 0 && reason.trim().length < 8 && <span className="err">A real reason, please — at least 8 characters.</span>}</div>
      <div className="field"><label>Ticket reference (optional)</label>
        <input value={ticket} onChange={(e) => setTicket(e.target.value)} placeholder="e.g. t1" /></div>
      <ModalForm onClose={() => setOpen(false)} danger label="Unlock for 30 minutes" disabled={reason.trim().length < 8}
        submit={async () => {
          // Deliberately NOT useQuery: sensitive data stays in component state.
          const g = await repo().requestBreakGlass(pet.id, reason.trim(), { ticket: ticket.trim() || undefined, minutes: 30 });
          onGrant(g); toast(`Break-glass open for ${pet.name}`, "30 minutes, audited, owner notified.");
        }} />
    </Modal>}
  </>;
}
