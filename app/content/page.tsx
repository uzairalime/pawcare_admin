"use client";
// Content & Contact: the app reads get_app_config() at launch, so a support
// email or privacy URL changes here, not in an app release. Edits always go
// through a draft, and a rollback writes a new version rather than rewriting
// history. This is current-state data, so the global date range deliberately
// doesn’t apply and isn’t part of the cache key.
import { Fragment, useState } from "react";
import { invalidate, qk, useQuery } from "@/lib/cache";
import { repo } from "@/lib/repository";
import { MODERATION_CONFIG_FIELDS } from "@/lib/moderation";
import type { ConfigVersion, Content, FeatureFlag } from "@/lib/types";
import {
  Card, Empty, Grid, Loading, Modal, Notice, Page, Pill, Table, Tabs, Toggle, fmtDate, toast, toneFor,
} from "@/components/ui";

type Tab = "config" | "help" | "copy" | "announcements" | "flags" | "control";

const FIELDS: Record<string, { label: string; help?: string; kind?: "email" | "url" | "number" | "boolean" }> = {
  support_email: { label: "Support email", kind: "email", help: "Shown in the app’s help and settings screens." },
  support_hours: { label: "Support hours", help: "Plain words, as an owner would read them." },
  privacy_url: { label: "Privacy policy URL", kind: "url" },
  terms_url: { label: "Terms URL", kind: "url" },
  company_name: { label: "Company name" },
  company_address: { label: "Company address", help: "Still to be confirmed before launch." },
  eu_representative: { label: "EU representative", help: "Article 27 — needed for Irish owners." },
  free_pet_limit: { label: "Pets on the free plan", kind: "number" },
  reminders_free: {
    label: "Reminders stay free",
    kind: "boolean",
    help: "A locked promise. Set this to false and the database refuses the draft — try it.",
  },
  records_never_locked: {
    label: "Records are never locked",
    kind: "boolean",
    help: "Also locked in the database, not just in this form.",
  },
  min_app_version: { label: "Minimum app version", help: "Older builds get asked to update at launch." },
};

const fieldLabel = (key: string) =>
  FIELDS[key]?.label ?? MODERATION_CONFIG_FIELDS.find((f) => f.flat === key)?.label
  ?? key.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());

function orderedKeys(values: Record<string, string>): string[] {
  const known = Object.keys(FIELDS).filter((k) => k in values);
  const rest = Object.keys(values).filter((k) => !(k in FIELDS)).sort();
  return [...known, ...rest];
}

/** Keys where this version differs from what’s live, in either direction. */
function diffKeys(version: ConfigVersion, published: ConfigVersion | undefined): string[] {
  if (!published || version.version === published.version) return [];
  const keys = new Set([...Object.keys(version.values), ...Object.keys(published.values)]);
  return orderedKeys(Object.fromEntries([...keys].map((k) => [k, ""])))
    .filter((k) => (version.values[k] ?? "") !== (published.values[k] ?? ""));
}

export default function ContentPage() {
  const [tab, setTab] = useState<Tab>("config");
  const { data, error } = useQuery(qk("content"), () => repo().content());

  if (!data) {
    return (
      <Page title="Content & Contact" sub="What the app reads at launch, and the words owners see.">
        <Loading error={error} />
      </Page>
    );
  }

  const germanPending = data.copyKeys.filter((c) => !c.de).length;

  return (
    <Page
      title="Content & Contact"
      sub="The app calls get_app_config() every time it launches, so contact and legal changes land without an app release. The date range doesn’t apply here — this is what’s live now."
    >
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "config", label: "Contact & legal" },
          { key: "help", label: "Help articles" },
          { key: "copy", label: "Copy & languages" },
          { key: "announcements", label: "Announcements" },
          { key: "flags", label: "Feature flags" },
          { key: "control", label: "App control" },
        ]}
      />

      {tab === "config" && <ConfigTab data={data} />}

      {tab === "help" && (
        <Card title="Help articles" accent="#1FA8A0">
          <p className="muted small" style={{ marginTop: 0 }}>
            Owners only ever see published articles. Anything clinical or legal — the
            travel window, for instance — sits in review until someone qualified has read
            it, the same rule Reference Data follows.
          </p>
          {data.helpArticles.length ? (
            <Table head={["Article", "Language", "Status", "Last updated"]}>
              {data.helpArticles.map((a) => (
                <tr key={a.id}>
                  <td><b>{a.title}</b></td>
                  <td><Pill tone={a.locale === "de" ? "lilac" : "teal"}>{a.locale}</Pill></td>
                  <td><Pill tone={toneFor(a.status)}>{a.status.replaceAll("_", " ")}</Pill></td>
                  <td>{fmtDate(a.updated)}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty text="No help articles yet." />}
          <p className="muted small">
            This panel reads articles; writing and editing them isn’t wired into the admin
            repository yet, so there’s no editor here pretending otherwise.
          </p>
        </Card>
      )}

      {tab === "copy" && (
        <>
          <div className="stat-list" style={{ marginBottom: 16 }}>
            <div><span>Copy keys</span><b>{data.copyKeys.length}</b></div>
            <div><span>English</span><b>{data.copyKeys.filter((c) => c.en).length} of {data.copyKeys.length}</b></div>
            <div><span>German pending</span><b>{germanPending}</b></div>
          </div>
          {germanPending > 0 && (
            <Notice>
              <b>German is the second language and it isn’t translated yet.</b> English ships
              first for the UK and Ireland. These keys stay visibly pending rather than
              getting machine-filled — care copy in the wrong words is worse than care copy
              that admits it’s coming.
            </Notice>
          )}
          <Card title="Copy keys" accent="#8B7CF6">
            {data.copyKeys.length ? (
              <Table head={["Key", "English", "German"]}>
                {data.copyKeys.map((c) => (
                  <tr key={c.key}>
                    <td><code>{c.key}</code></td>
                    <td>{c.en}</td>
                    <td>{c.de ?? <Pill tone="amber">Pending</Pill>}</td>
                  </tr>
                ))}
              </Table>
            ) : <Empty text="No copy keys yet." />}
          </Card>
        </>
      )}

      {tab === "announcements" && (
        <>
          <Notice tone="lilac">
            Announcements are in-app cards with a country and a window — they aren’t push
            notifications, and they never compete with a dose reminder. Marketing sends
            live under Messaging, behind consent and an approver.
          </Notice>
          <AnnouncementEditor announcements={data.announcements} />
          {data.announcements.length ? (
            <Grid cols={2}>
              {data.announcements.map((a) => (
                <Card key={a.id} title={a.title} accent={a.status === "live" ? "#3FA45B" : "#E8B33C"}>
                  <p style={{ marginTop: 0 }}>{a.body}</p>
                  <div className="row">
                    <Pill tone={toneFor(a.status)}>{a.status}</Pill>
                    {a.countries.map((c) => <Pill key={c} tone="teal">{c}</Pill>)}
                    {!a.countries.length && <Pill tone="neutral">Everywhere</Pill>}
                  </div>
                  <p className="muted small" style={{ marginBottom: 0 }}>
                    {fmtDate(a.starts)} → {fmtDate(a.ends)}
                  </p>
                </Card>
              ))}
            </Grid>
          ) : <Empty text="No announcements yet." />}
        </>
      )}

      {tab === "flags" && <FlagsTab flags={data.flags} />}
      {tab === "control" && <AppControl data={data} />}
    </Page>
  );
}

function ConfigTab({ data }: { data: Content }) {
  const published = data.config.find((v) => v.status === "published");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirm, setConfirm] = useState<{ kind: "publish" | "rollback"; version: number } | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(kind: "publish" | "rollback", version: number) {
    setBusy(true); setError(""); setNotice("");
    try {
      if (kind === "publish") await repo().publishConfig(version);
      else await repo().rollbackConfig(version);
      invalidate("content"); invalidate("moderation-config");
      setConfirm(null);
      toast(kind === "publish" ? "Published" : "Rolled back", `Version ${version} is live on next launch.`);
      setNotice(kind === "publish"
        ? `Version ${version} is live. Apps pick it up on their next launch — no release needed.`
        : `Version ${version}'s values are live again, written as a brand-new version. The old history is untouched.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {error && <Notice tone="red"><b>That didn’t go through.</b> {error}</Notice>}
      {notice && <Notice tone="teal">{notice}</Notice>}

      {published ? (
        // Keyed on the published version: publishing or rolling back reloads the
        // editor from what’s actually live, while saving a draft keeps your edits.
        <ConfigEditor key={published.version} published={published} />
      ) : (
        <Notice tone="red">
          <b>There’s no published config.</b> The app would fall back to its bundled
          defaults at launch, so this needs fixing before anything else here.
        </Notice>
      )}

      <div style={{ height: 16 }} />
      <Card title="Version history" accent="#8B7CF6">
        <p className="muted small" style={{ marginTop: 0 }}>
          Nothing here gets rewritten. Publishing supersedes the old version, and a
          rollback copies an old version’s values into a new one — so the audit trail
          always reads forwards.
        </p>
        <Table head={["Version", "Status", "Created", "By", "Note", "Changed vs live", ""]}>
          {data.config.map((v) => {
            const changed = diffKeys(v, published);
            const open = expanded === v.version;
            return (
              <Fragment key={v.version}>
                <tr>
                  <td><b>v{v.version}</b></td>
                  <td>
                    <Pill tone={v.status === "published" ? "green" : v.status === "draft" ? "amber" : "neutral"}>
                      {v.status === "published" ? "Live" : v.status}
                    </Pill>
                  </td>
                  <td>{fmtDate(v.createdAt)}</td>
                  <td>{v.createdBy}</td>
                  <td>{v.note}</td>
                  <td>
                    {v.version === published?.version
                      ? <span className="muted small">This is what’s live</span>
                      : changed.length
                        ? <span className="row">{changed.map((k) => <Pill key={k} tone="lilac">{fieldLabel(k)}</Pill>)}</span>
                        : <span className="muted small">No differences</span>}
                  </td>
                  <td>
                    <div className="row">
                      {v.version !== published?.version && changed.length > 0 && (
                        <button className="btn small" onClick={() => setExpanded(open ? null : v.version)}>
                          {open ? "Hide diff" : "Compare"}
                        </button>
                      )}
                      {v.status === "draft" && (
                        <button className="btn small primary" onClick={() => setConfirm({ kind: "publish", version: v.version })}>
                          Publish draft
                        </button>
                      )}
                      {v.status === "superseded" && (
                        <button className="btn small" onClick={() => setConfirm({ kind: "rollback", version: v.version })}>
                          Roll back to this
                        </button>
                      )}
                    </div>
                    {confirm?.version === v.version && (
                      <div className="reason-box" style={{ marginTop: 8 }}>
                        <b>{confirm.kind === "publish"
                          ? `Publish v${v.version} to every app?`
                          : `Roll back to v${v.version}'s values?`}</b>
                        <span className="muted small">
                          {confirm.kind === "publish"
                            ? "Owners get it on their next launch. The current version stays in the history, superseded."
                            : "This writes a new version carrying those values. It doesn’t delete or rewrite anything in between."}
                        </span>
                        <div className="row">
                          <button className="btn small primary" disabled={busy} onClick={() => void run(confirm.kind, v.version)}>
                            {busy ? "Working…" : confirm.kind === "publish" ? "Yes, publish it" : "Yes, roll back"}
                          </button>
                          <button className="btn small" onClick={() => setConfirm(null)}>Cancel</button>
                        </div>
                      </div>
                    )}
                  </td>
                </tr>
                {open && published && (
                  <tr>
                    <td colSpan={7} style={{ background: "#FFF9F1" }}>
                      <Table head={["Field", `v${v.version}`, `Live (v${published.version})`]}>
                        {changed.map((k) => (
                          <tr key={k}>
                            <td><b>{fieldLabel(k)}</b><div className="muted small"><code>{k}</code></div></td>
                            <td>{v.values[k] || <span className="muted">—</span>}</td>
                            <td>{published.values[k] || <span className="muted">—</span>}</td>
                          </tr>
                        ))}
                      </Table>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </Table>
      </Card>
    </>
  );
}

function ConfigEditor({ published }: { published: ConfigVersion }) {
  const [values, setValues] = useState<Record<string, string>>({ ...published.values });
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const keys = orderedKeys(published.values);
  const changed = keys.filter((k) => (values[k] ?? "") !== (published.values[k] ?? ""));
  const moderationKeys = MODERATION_CONFIG_FIELDS.map((f) => f.flat).filter((k) => k in published.values);
  const mainKeys = keys.filter((k) => !moderationKeys.includes(k));

  const renderField = (key: string) => {
    const field = FIELDS[key];
    const mod = MODERATION_CONFIG_FIELDS.find((f) => f.flat === key);
    const isChanged = changed.includes(key);
    return (
      <div className="field" key={key}>
        <label htmlFor={`cfg-${key}`}>
          {fieldLabel(key)} {isChanged && <Pill tone="orange">Changed</Pill>}
        </label>
        {mod?.choices ? (
          <select id={`cfg-${key}`} value={values[key] ?? mod.choices[0][0]}
            onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}>
            {mod.choices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        ) : field?.kind === "boolean" ? (
          <select
            id={`cfg-${key}`}
            value={values[key] ?? "true"}
            onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
          >
            <option value="true">true — the promise stands</option>
            <option value="false">false — the database will refuse this</option>
          </select>
        ) : (
          <input
            id={`cfg-${key}`}
            type={mod ? "number" : field?.kind === "email" ? "email" : field?.kind === "url" ? "url" : "text"}
            min={mod ? (mod.allowZero ? 0 : 1) : undefined} max={mod ? 3660 : undefined}
            inputMode={mod || field?.kind === "number" ? "numeric" : undefined}
            value={values[key] ?? ""}
            onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
          />
        )}
        <div className="muted small" style={{ marginTop: 4 }}>
          <code>{mod ? `moderation.${mod.key}` : key}</code>{(mod?.help ?? field?.help) ? ` · ${mod?.help ?? field?.help}` : ""}
          {isChanged && <> · live now: “{published.values[key]}”</>}
        </div>
      </div>
    );
  };

  async function save() {
    setBusy(true); setError(""); setNotice("");
    try {
      await repo().saveConfigDraft(values, note.trim());
      invalidate("content");
      setNote("");
      setNotice("Draft saved. Nothing owners see has changed yet — publish it from the version history below when you’re ready.");
    } catch (e) {
      // Database refusals (paywalling reminders, locking records, a malformed
      // support email) surface here verbatim, and the draft stays in the form.
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={`Contact & legal · live version ${published.version}`} accent="#F07D1A">
      <Notice tone="teal">
        The app reads <code>get_app_config()</code> at launch, so changing the support
        email, hours or a legal URL here needs no app release and no store review. Edits
        save as a draft first; owners only ever see a published version.
      </Notice>
      {error && <Notice tone="red"><b>The database refused that draft.</b> {error} Your edits are still in the form.</Notice>}
      {notice && <Notice tone="teal">{notice}</Notice>}
      <div style={{ display: "flex", gap: 22, alignItems: "flex-start", flexWrap: "wrap" }}><div style={{ flex: 1, minWidth: 300 }}>

      <Grid cols={2}>{mainKeys.map(renderField)}</Grid>

      <h3>Moderation &amp; refunds</h3>
      <p className="muted small" style={{ marginTop: 0 }}>
        Every judgement call in the rule set lives here, so flipping one is a draft and a
        publish rather than a release. The database reads the object through
        <code> moderation_config()</code> and falls back to the contract defaults for anything
        missing, and it validates these on save — a finder mode that isn&apos;t label or hold
        won&apos;t go through. Two of them aren&apos;t preferences at all: the cooling-off window
        and the refund deadline are statutory.
      </p>
      <Grid cols={2}>{moderationKeys.map(renderField)}</Grid>

      {changed.length > 0 ? (
        <div style={{ marginBottom: 14 }}>
          <h3 style={{ marginTop: 4 }}>{changed.length} change{changed.length === 1 ? "" : "s"} vs live v{published.version}</h3>
          <Table head={["Field", "Live now", "Your draft"]}>
            {changed.map((k) => (
              <tr key={k}>
                <td><b>{fieldLabel(k)}</b></td>
                <td className="muted">{published.values[k] || "—"}</td>
                <td><b>{values[k] || "—"}</b></td>
              </tr>
            ))}
          </Table>
        </div>
      ) : (
        <p className="muted small">No changes yet — the form shows exactly what’s live.</p>
      )}

      <div className="field">
        <label htmlFor="cfg-note">Why is this changing?</label>
        <input
          id="cfg-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="e.g. Support hours extended for launch week"
        />
      </div>
      <div className="row">
        <button className="btn primary" disabled={busy || !changed.length} onClick={() => void save()}>
          {busy ? "Saving…" : "Save as draft"}
        </button>
        {changed.length > 0 && (
          <button
            className="btn"
            onClick={() => { setValues({ ...published.values }); setError(""); setNotice(""); }}
          >
            Discard
          </button>
        )}
      </div>
      </div>
      <PhonePreview values={values} />
      </div>
    </Card>
  );
}

function FlagsTab({ flags }: { flags: FeatureFlag[] }) {
  const [error, setError] = useState("");
  return (
    <>
      <Notice tone="lilac">
        A flag can be on for a slice of owners while you watch it. Clinical features are
        the exception: they stay off until a named vet has approved the content behind
        them, however finished the code looks.
      </Notice>
      {error && <Notice tone="red"><b>That didn’t go through.</b> {error}</Notice>}
      {flags.length ? (
        <Grid cols={2}>
          {flags.map((flag) => (
            <FlagCard
              key={`${flag.key}-${flag.enabled}-${flag.rollout}-${flag.updated}`}
              flag={flag}
              onError={setError}
            />
          ))}
        </Grid>
      ) : <Empty text="No feature flags yet." />}
    </>
  );
}

function FlagCard({ flag, onError }: { flag: FeatureFlag; onError: (m: string) => void }) {
  const [rollout, setRollout] = useState(flag.rollout);
  const [busy, setBusy] = useState(false);
  const clinical = flag.key.includes("symptom") || /vet/i.test(flag.description);
  const dirty = rollout !== flag.rollout;

  async function apply(enabled: boolean, next: number) {
    setBusy(true); onError("");
    try {
      await repo().setFeatureFlag(flag.key, enabled, next);
      invalidate("content");
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={flag.key.replaceAll("_", " ")} accent={flag.enabled ? "#3FA45B" : "#E3D7C4"}>
      <p style={{ marginTop: 0 }}>{flag.description}</p>
      <div className="row" style={{ marginBottom: 10 }}>
        <code className="muted small">{flag.key}</code>
        {flag.countries.length
          ? flag.countries.map((c) => <Pill key={c} tone="teal">{c}</Pill>)
          : <Pill tone="neutral">No countries yet</Pill>}
        <span className="muted small">Updated {fmtDate(flag.updated)}</span>
      </div>

      {clinical && !flag.enabled && (
        <Notice>
          <b>Off on purpose.</b> This one waits for a named vet reviewer in Reference Data,
          not for a release slot.
        </Notice>
      )}

      <Toggle
        on={flag.enabled}
        label={busy ? "Saving…" : flag.enabled ? "On" : "Off"}
        onChange={(enabled) => { if (!busy) void apply(enabled, rollout); }}
      />

      <div style={{ marginTop: 16 }}>
        <label htmlFor={`roll-${flag.key}`}>
          Rollout · {rollout}% of eligible owners{dirty ? ` (live: ${flag.rollout}%)` : ""}
        </label>
        <input
          id={`roll-${flag.key}`}
          type="range"
          min={0}
          max={100}
          step={5}
          value={rollout}
          onChange={(e) => setRollout(Number(e.target.value))}
          style={{ accentColor: "#F07D1A", padding: 0, border: 0 }}
        />
        <div className="bar-axis"><span>0%</span><span>50%</span><span>100%</span></div>
      </div>

      {flag.enabled && rollout === 0 && (
        <p className="muted small">On at 0% reaches nobody. That’s a fine staging step, just not a launch.</p>
      )}
      <div className="row" style={{ marginTop: 10 }}>
        <button className="btn small primary" disabled={busy || !dirty} onClick={() => void apply(flag.enabled, rollout)}>
          {busy ? "Saving…" : `Apply ${rollout}% rollout`}
        </button>
        {dirty && <button className="btn small" onClick={() => setRollout(flag.rollout)}>Reset</button>}
      </div>
    </Card>
  );
}

/** 230px phone that updates on every keystroke, exactly as the prototype did. */
function PhonePreview({ values }: { values: Record<string, string> }) {
  return <div style={{ position: "sticky", top: 110 }}>
    <p className="muted small" style={{ textAlign: "center", margin: "0 0 8px" }}><b>Live preview</b> · updates as you type</p>
    <div className="phone"><div className="phone-screen">
      <div className="phone-notch" />
      <div style={{ background: "#e2620f", color: "#fff", padding: "16px 16px 20px" }}>
        <div style={{ fontFamily: "Nunito", fontWeight: 900, fontSize: 19 }}>🐾 PawCare</div>
        <div style={{ opacity: .9, fontSize: 11.5, marginTop: 3 }}>Milo &amp; Luna are up to date today</div>
      </div>
      <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ background: "#fff", borderRadius: 16, padding: 12 }}>
          <b style={{ fontFamily: "Nunito" }}>Today</b>
          <div className="muted" style={{ fontSize: 11.5 }}>✓ Morning dose given · walk logged</div>
        </div>
        <div style={{ background: "#fff", borderRadius: 16, padding: 12 }}>
          <b style={{ fontFamily: "Nunito", fontSize: 14 }}>Help &amp; contact</b>
          <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 7, fontSize: 11.5 }}>
            <span>✉️ <b>{values.support_email || "—"}</b></span>
            <span>🕘 {values.support_hours || "—"}</span>
            <span style={{ color: "#b85e08", fontWeight: 700 }}>Privacy policy ›</span>
            <span style={{ color: "#b85e08", fontWeight: 700 }}>Terms ›</span>
            <span className="muted">{values.company_name || "—"}</span>
            <span className="muted">{values.company_address || ""}</span>
            {values.eu_representative && <span className="muted">EU rep: {values.eu_representative}</span>}
          </div>
        </div>
        <div className="muted" style={{ fontSize: 10.5, textAlign: "center" }}>
          Free plan · {values.free_pet_limit || "2"} pets · reminders free · min version {values.min_app_version || "—"}
        </div>
      </div>
    </div></div>
  </div>;
}

function AnnouncementEditor({ announcements }: { announcements: Content["announcements"] }) {
  const [editing, setEditing] = useState<string | undefined>(undefined);
  const [title, setTitle] = useState(""); const [body, setBody] = useState("");
  const [countries, setCountries] = useState("GB,IE"); const [starts, setStarts] = useState(""); const [ends, setEnds] = useState("");
  const [status, setStatus] = useState<"draft"|"scheduled"|"live">("draft"); const [err, setErr] = useState("");
  const load = (a: Content["announcements"][0]) => { setEditing(a.id); setTitle(a.title); setBody(a.body); setCountries(a.countries.join(",")); setStarts(a.starts); setEnds(a.ends); setStatus(a.status === "ended" ? "draft" : a.status); };
  return <><Card title={editing ? "Edit announcement" : "New announcement"} accent="#e2620f">
    <div className="row" style={{ marginBottom: 12 }}>
      {announcements.map((a) => <button key={a.id} className="btn small" onClick={() => load(a)}>Edit “{a.title}”</button>)}
      {editing && <button className="btn small" onClick={() => { setEditing(undefined); setTitle(""); setBody(""); }}>Start a new one</button>}
    </div>
    <Grid cols={2}>
      <div className="field"><label>Title</label><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Travel countdown is live" /></div>
      <div className="field"><label>Countries (comma separated)</label><input value={countries} onChange={(e) => setCountries(e.target.value)} /></div>
    </Grid>
    <div className="field"><label>Body</label><textarea rows={2} value={body} onChange={(e) => setBody(e.target.value)} /></div>
    <Grid cols={2}>
      <div className="field"><label>Starts</label><input type="date" value={starts} onChange={(e) => setStarts(e.target.value)} /></div>
      <div className="field"><label>Ends</label><input type="date" value={ends} onChange={(e) => setEnds(e.target.value)} /></div>
    </Grid>
    <div className="row">
      {(["draft", "scheduled", "live"] as const).map((x) => <button key={x} className={`btn small${status === x ? " primary" : ""}`} onClick={() => setStatus(x)}>{x}</button>)}
      <button className="btn primary" disabled={!title.trim() || !body.trim() || !starts || !ends} onClick={async () => {
        if (ends < starts) { setErr("The end date is before the start — announcements don't run backwards."); return; }
        try { await repo().saveAnnouncement({ id: editing, title: title.trim(), body: body.trim(), countries: countries.split(",").map((c) => c.trim().toUpperCase()).filter(Boolean), starts, ends, status });
          invalidate("content"); invalidate("audit"); toast("Announcement saved", status === "live" ? "Owners in those countries see it on next launch." : `Saved as ${status}.`); setEditing(undefined); setTitle(""); setBody(""); }
        catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
      }}>Save announcement</button>
    </div>
    {err && <p className="err">{err}</p>}
  </Card><div style={{ height: 16 }} /></>;
}

function AppControl({ data }: { data: Content }) {
  const [m, setM] = useState(data.maintenance); const [confirm, setConfirm] = useState(false); const [err, setErr] = useState("");
  const save = async (next: typeof m) => {
    try { await repo().setMaintenance(next); setM(next); invalidate("content"); invalidate("settings"); invalidate("audit");
      toast(next.enabled ? "Maintenance mode is on" : "App control saved", next.enabled ? "Owners see your message; reminders already scheduled still fire." : "Minimum version and flags updated."); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  return <>
    {m.enabled && <Notice tone="red"><b>Maintenance mode is on.</b> Owners are seeing “{m.message || "no message was set"}”. Scheduled reminders still fire — maintenance never eats a dose.</Notice>}
    <Card title="Maintenance mode" accent="#D64545">
      <div className="field"><label>Message owners will read</label>
        <textarea rows={2} value={m.message} onChange={(e) => setM({ ...m, message: e.target.value })} placeholder="We're fixing a sync problem — your pets' records are safe and reminders still work." /></div>
      <div className="row">
        {m.enabled
          ? <button className="btn primary" onClick={() => void save({ ...m, enabled: false })}>Turn maintenance off</button>
          : <button className="btn" style={{ color: "var(--red)", borderColor: "#F0C9C9" }} onClick={() => setConfirm(true)}>Turn maintenance on…</button>}
      </div>
      {confirm && <Modal title="Put PawCare into maintenance?" onClose={() => setConfirm(false)}>
        <Notice tone="red"><b>Every owner sees this on next launch.</b> Records stay safe, scheduled reminders still fire, and nothing gets deleted — but nobody can use the app until you turn it off.</Notice>
        <p className="small">Message: <b>“{m.message || "— no message set, and that's worth fixing first"}”</b></p>
        <div className="row">
          <button className="btn primary" style={{ background: "var(--red)", borderColor: "var(--red)" }} disabled={!m.message.trim()}
            onClick={async () => { await save({ ...m, enabled: true }); setConfirm(false); }}>Yes, turn it on</button>
          <button className="btn" onClick={() => setConfirm(false)}>Cancel</button>
        </div>
      </Modal>}
    </Card>
    <div style={{ height: 16 }} />
    <Card title="Versions" accent="#F07D1A">
      <Grid cols={2}>
        <div className="field"><label>Minimum app version</label><input value={m.minVersion} onChange={(e) => setM({ ...m, minVersion: e.target.value })} />
          <div className="muted small">Older builds get asked, politely, to update.</div></div>
        <div className="field"><label>Force update below</label><input value={m.forceBelow} onChange={(e) => setM({ ...m, forceBelow: e.target.value })} />
          <div className="muted small">Check Operations → versions first: the tail here is real people with doses due tonight.</div></div>
      </Grid>
      {err && <p className="err">{err}</p>}
      <button className="btn primary" onClick={() => void save(m)}>Save version rules</button>
    </Card>
    <div style={{ height: 16 }} />
    <FlagsTab flags={data.flags} />
  </>;
}
