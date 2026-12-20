"use client";
// The pieces App Settings and Legal Documents share: a typed field that
// shows its SQL bound and its consequence, a change table, and the audit
// log with before and after. Nothing here is a free-text box for a number
// the database will refuse — lead times are lists, countries come from the
// registry, and a limit is a whole number with its range on it.
import { useState, type ReactNode } from "react";
import {
  KILL_SWITCHES, diffConfigs, fieldFor, formatValue, normalizeConfig, sameValue,
  type ConfigVersionRow, type SettingChange, type SettingField, type SettingValue,
} from "@/lib/app-settings";
import { invalidate } from "@/lib/cache";
import { repo } from "@/lib/repository";
import type { AuditEntry, FeatureFlag } from "@/lib/types";
import { Card, Empty, Grid, Modal, Notice, Pill, Table, Toggle, fmtDate, toast } from "./ui";
import { CountryChips } from "./global-ui";

export const fmtAt = (d: string | null | undefined) => {
  if (!d) return "—";
  const t = new Date(d.length <= 10 ? d + "T00:00:00Z" : d);
  return Number.isNaN(t.getTime()) ? d
    : t.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";
};

/* ----------------------------------------------------------------- field */

export function SettingInput({ field, value, published, error, onChange, onRevert }: {
  field: SettingField; value: SettingValue; published: SettingValue;
  error?: string; onChange: (v: SettingValue) => void; onRevert: () => void;
}) {
  const changed = !sameValue(value, published);
  const id = `set-${field.section}-${field.key}`;
  const text = (v: SettingValue) => (typeof v === "string" ? v : "");
  const setText = (raw: string) => onChange(raw.trim() === "" && field.nullable ? null : raw);

  let control: ReactNode;
  if (field.kind === "bool") {
    control = <div style={{ padding: "6px 0 2px" }}>
      <Toggle on={value === true} label={value === true ? "On" : "Off"} onChange={(v) => onChange(v)} />
    </div>;
  } else if (field.kind === "choice") {
    control = <select id={id} value={text(value)} onChange={(e) => onChange(e.target.value)}>
      {field.choices!.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
    </select>;
  } else if (field.kind === "countries") {
    const list = Array.isArray(value) ? (value as string[]) : [];
    control = <div style={{ padding: "4px 0" }}><CountryChips value={list} onChange={onChange} /></div>;
  } else if (field.kind === "lead") {
    const list = (Array.isArray(value) ? value : []) as number[];
    const set = (next: number[]) => onChange(next);
    control = <div>
      <div className="row" style={{ alignItems: "flex-start" }}>
        {list.map((n, i) => <span key={i} className="lead-chip">
          <input type="number" min={field.min} max={field.max} step={1} value={Number.isFinite(n) ? n : ""}
            aria-label={`${field.label}, lead ${i + 1}`}
            onChange={(e) => set(list.map((x, j) => (j === i ? (e.target.value === "" ? Number.NaN : Number(e.target.value)) : x)))} />
          {list.length > 1 && <button type="button" className="lead-x" aria-label={`Remove the ${n} lead`}
            onClick={() => set(list.filter((_, j) => j !== i))}>×</button>}
        </span>)}
        <span className="muted small" style={{ alignSelf: "center" }}>{field.unit} ahead</span>
        {list.length < 4 && <button type="button" className="btn small"
          onClick={() => set([...list, Math.max(field.min ?? 0, (list[list.length - 1] ?? 1) - 1)])}>Add a lead</button>}
        {list.some((x, i) => i > 0 && x >= list[i - 1]) && list.every((x) => Number.isFinite(x)) && (
          <button type="button" className="btn small"
            onClick={() => set([...new Set(list)].sort((a, b) => b - a))}>Sort largest first</button>
        )}
      </div>
    </div>;
  } else if (field.kind === "int") {
    control = <div className="row" style={{ flexWrap: "nowrap" }}>
      <input id={id} type="number" min={field.min} max={field.max} step={1} inputMode="numeric"
        style={{ maxWidth: 150 }} value={typeof value === "number" && Number.isFinite(value) ? value : ""}
        onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} />
      {field.unit && <span className="muted small">{field.unit}</span>}
    </div>;
  } else if (field.kind === "longtext") {
    control = <textarea id={id} rows={3} maxLength={field.maxLength ? field.maxLength + 80 : undefined}
      placeholder={field.placeholder} value={text(value)} onChange={(e) => setText(e.target.value)} />;
  } else {
    control = <input id={id}
      type={field.kind === "email" ? "email" : field.kind === "url" ? "url" : field.kind === "time" ? "time" : "text"}
      placeholder={field.placeholder ?? (field.nullable ? "Not set yet" : undefined)}
      value={text(value)} onChange={(e) => setText(e.target.value)} />;
  }

  return <div className={`setting-field${changed ? " changed" : ""}${error ? " bad" : ""}`}>
    <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
      <label htmlFor={id} style={{ marginBottom: 0 }}>{field.label}</label>
      {changed && <span className="row" style={{ gap: 6 }}>
        <Pill tone="orange">Unsaved</Pill>
        <button type="button" className="btn small" onClick={onRevert}>Undo</button>
      </span>}
    </div>
    <div style={{ marginTop: 6 }}>{control}</div>
    {error && <p className="err" role="alert" style={{ margin: "6px 0 0" }}>{error}</p>}
    <p className="muted small" style={{ margin: "6px 0 0" }}>
      <b>{field.bounds}.</b> {field.help}
    </p>
    <p className="muted small" style={{ margin: "4px 0 0" }}>
      <code>{field.section}.{field.key}</code>
      {changed
        ? <> · live now: <b>{formatValue(field, published)}</b></>
        : value == null ? <> · empty on purpose until a real value exists</> : null}
      {field.maxLength && typeof value === "string" && value.length > 0
        ? <> · {value.length}/{field.maxLength} characters</> : null}
    </p>
  </div>;
}

/* --------------------------------------------------------------- changes */

export function ChangeTable({ changes, onRevert, beforeLabel = "Live now", afterLabel = "After publishing" }: {
  changes: SettingChange[]; onRevert?: (c: SettingChange) => void;
  beforeLabel?: string; afterLabel?: string;
}) {
  if (!changes.length) return <Empty text="No differences." />;
  return <Table head={["Setting", beforeLabel, afterLabel, ...(onRevert ? [""] : [])]}>
    {changes.map((c) => <tr key={c.path}>
      <td><b>{c.field.label}</b><div className="muted small"><code>{c.path}</code></div></td>
      <td className="muted">{formatValue(c.field, c.before)}</td>
      <td><b>{formatValue(c.field, c.after)}</b></td>
      {onRevert && <td><button className="btn small" onClick={() => onRevert(c)}>Undo</button></td>}
    </tr>)}
  </Table>;
}

/* ----------------------------------------------------------------- audit */

function parseJson(v?: string): Record<string, unknown> | null {
  if (!v) return null;
  try {
    const x = JSON.parse(v) as unknown;
    return x && typeof x === "object" && !Array.isArray(x) ? x as Record<string, unknown> : null;
  } catch { return null; }
}
const isConfig = (x: Record<string, unknown> | null) =>
  Boolean(x && ("contact" in x || "paywall" in x || "moderation" in x));

/** Before and after as the settings that actually moved, not two walls of
 *  JSON. A draft has no before, so it says that instead of diffing against
 *  whatever happens to be live today. */
export function AuditDiff({ entry }: { entry: AuditEntry }) {
  const before = parseJson(entry.before);
  const after = parseJson(entry.after);
  if (isConfig(before) && isConfig(after)) {
    const changes = diffConfigs(normalizeConfig(before), normalizeConfig(after));
    return changes.length
      ? <ChangeTable changes={changes} beforeLabel="Before" afterLabel="After" />
      : <p className="muted small" style={{ margin: 0 }}>No contract setting moved — the version changed, the values didn&apos;t.</p>;
  }
  if (isConfig(after) && !before)
    return <p className="muted small" style={{ margin: 0 }}>
      A draft carries the whole config and replaces nothing, so the log holds its full contents rather than a before. Compare it against live in the version history above.
    </p>;
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])]
    .filter((k) => JSON.stringify(before?.[k] ?? null) !== JSON.stringify(after?.[k] ?? null));
  if (!keys.length)
    return <p className="muted small" style={{ margin: 0 }}>
      {entry.before || entry.after ? `${entry.before ?? "—"} → ${entry.after ?? "—"}` : "No before or after on this entry."}
    </p>;
  const show = (v: unknown) => v == null ? "—" : Array.isArray(v) ? (v.length ? v.join(", ") : "everywhere") : String(v);
  return <Table head={["Field", "Before", "After"]}>
    {keys.map((k) => <tr key={k}>
      <td><code className="small">{k}</code></td>
      <td className="muted">{show(before?.[k])}</td>
      <td><b>{show(after?.[k])}</b></td>
    </tr>)}
  </Table>;
}

export function AuditList({ entries, note, empty }: {
  entries: AuditEntry[]; note: string | null; empty: string;
}) {
  const [open, setOpen] = useState<string | null>(null);
  if (note) return <Notice tone="amber">{note}</Notice>;
  if (!entries.length) return <Empty text={empty} />;
  return <div>
    {entries.map((a) => <div className="audit-row" key={a.id}>
      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <div style={{ minWidth: 0 }}>
          <div className="row">
            <Pill tone={a.action.includes("published") ? "green" : a.action.includes("rollback") ? "amber" : "lilac"}>{a.action}</Pill>
            <b className="small">{a.target}</b>
            <span className="muted small">{fmtAt(a.at)} · {a.actor}</span>
          </div>
          {a.reason && <p className="small" style={{ margin: "5px 0 0" }}>{a.reason}</p>}
        </div>
        {(a.before || a.after) && <button className="btn small" onClick={() => setOpen(open === a.id ? null : a.id)}>
          {open === a.id ? "Hide before / after" : "Before / after"}
        </button>}
      </div>
      {open === a.id && <div style={{ marginTop: 10 }}><AuditDiff entry={a} /></div>}
    </div>)}
  </div>;
}

/* ---------------------------------------------------------- kill switches */

function KillSwitch({ flag, onError }: { flag: FeatureFlag; onError: (m: string) => void }) {
  const spec = KILL_SWITCHES.find((k) => k.key === flag.key)!;
  const [enabled, setEnabled] = useState(flag.enabled);
  const [rollout, setRollout] = useState(flag.rollout);
  const [countries, setCountries] = useState<string[]>(flag.countries);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const dirty = enabled !== flag.enabled || rollout !== flag.rollout
    || JSON.stringify(countries) !== JSON.stringify(flag.countries);
  const turningOff = flag.enabled && !enabled;

  async function apply() {
    setBusy(true); onError("");
    try {
      await repo().setFeatureFlag(flag.key, enabled, rollout, countries);
      invalidate("app-settings"); invalidate("audit");
      setConfirm(false);
      toast(`${spec.label} saved`, enabled
        ? `On for ${rollout}% of ${countries.length ? countries.join(" and ") : "everyone"}. SQL resolves who that is, so the button and the trigger can't disagree.`
        : `Off. ${spec.keeps}`);
    } catch (e) { onError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  return <Card title={spec.label} accent={flag.enabled ? "#3FA45B" : "#D64545"}>
    <div className="row" style={{ marginBottom: 8 }}>
      <code className="muted small">{flag.key}</code>
      <Pill tone={flag.enabled ? "green" : "red"}>
        {flag.enabled ? `On · ${flag.rollout}%${flag.countries.length ? ` · ${flag.countries.join(" + ")}` : " · everywhere"}` : "Off"}
      </Pill>
      {flag.updated && <span className="muted small">Last changed {fmtDate(flag.updated)}</span>}
      {dirty && <Pill tone="orange">Unsaved</Pill>}
    </div>
    <p className="small" style={{ marginTop: 0 }}><b>Off means:</b> {spec.off}</p>
    <p className="small muted">{spec.keeps} The app pauses the creation button with “paused for a little while” — it never hides records somebody already made.</p>

    <Toggle on={enabled} label={enabled ? "On" : "Off"} onChange={setEnabled} />
    <div style={{ marginTop: 14 }}>
      <label htmlFor={`roll-${flag.key}`}>Rollout · {rollout}% of eligible owners</label>
      <input id={`roll-${flag.key}`} type="range" min={0} max={100} step={5} value={rollout}
        disabled={!enabled} onChange={(e) => setRollout(Number(e.target.value))}
        style={{ accentColor: "#F07D1A", padding: 0, border: 0 }} />
      <div className="bar-axis"><span>0%</span><span>50%</span><span>100%</span></div>
      <p className="muted small" style={{ margin: "6px 0 0" }}>
        SQL hashes the user id with the flag key, so the same people keep the feature instead of it flickering between launches — and the trigger uses that same answer.
        {enabled && rollout === 0 ? " On at 0% reaches nobody, which is a fine staging step and not a launch." : ""}
      </p>
    </div>
    <div style={{ marginTop: 12 }}>
      <label>Countries</label>
      <CountryChips value={countries} onChange={setCountries} everywhere />
      <p className="muted small" style={{ margin: "6px 0 0" }}>
        Picking a country means owners elsewhere don&apos;t get the feature at all, whatever the rollout says.
      </p>
    </div>
    <div className="row" style={{ marginTop: 14 }}>
      <button className="btn small primary" disabled={busy || !dirty}
        onClick={() => (turningOff ? setConfirm(true) : void apply())}>
        {busy ? "Saving…" : "Save this switch"}
      </button>
      {dirty && <button className="btn small" onClick={() => {
        setEnabled(flag.enabled); setRollout(flag.rollout); setCountries(flag.countries);
      }}>Undo</button>}
      <span className="muted small">Saves immediately — switches aren&apos;t part of a config draft.</span>
    </div>
    {confirm && <Modal title={`Turn ${spec.label.toLowerCase()} off?`} onClose={() => setConfirm(false)}>
      <Notice tone="red"><b>{spec.off}</b></Notice>
      <p className="small">{spec.keeps} This is audited with before and after, and turning it back on is the same switch.</p>
      <div className="row">
        <button className="btn primary" disabled={busy} onClick={() => void apply()}>
          {busy ? "Saving…" : "Yes, turn it off"}
        </button>
        <button className="btn" onClick={() => setConfirm(false)}>Cancel</button>
      </div>
    </Modal>}
  </Card>;
}

export function KillSwitches({ flags, ignored }: { flags: FeatureFlag[]; ignored: string[] }) {
  const [error, setError] = useState("");
  return <>
    <Notice tone="lilac">
      <b>Three switches, because three database triggers read them.</b> There&apos;s no “new flag”
      box any more: a flag nothing checks is a toggle wired to nothing, and
      <code> admin_set_feature_flag()</code> refuses any other key. The old symptom-router and
      travel-countdown flags went with it — clinical content waits for a named vet in
      Reference Data, which was never really a toggle&apos;s decision.
    </Notice>
    {ignored.length > 0 && <Notice tone="amber">
      The database also holds {ignored.map((k) => <code key={k}>{k} </code>)}. No code reads
      {ignored.length === 1 ? " it" : " them"}, so {ignored.length === 1 ? "it isn't" : "they aren't"} shown as a control.
    </Notice>}
    {error && <Notice tone="red"><b>That didn&apos;t go through.</b> {error}</Notice>}
    <Grid cols={2}>
      {flags.map((f) => <KillSwitch key={`${f.key}-${f.enabled}-${f.rollout}-${f.countries.join()}`}
        flag={f} onError={setError} />)}
    </Grid>
  </>;
}

/* ----------------------------------------------------------- not settings */

const NOT_SETTINGS: [string, string][] = [
  ["Store prices and trial length",
    "Apple and Google own the amounts and the introductory offer. This panel displays the synced offering and controls which products are offered; it doesn't get a price box, and the trial-days box that used to sit in Subscriptions is gone because the app never showed it. Change prices in App Store Connect and Play Console, then check the sync in Subscriptions."],
  ["An SOS number",
    "There isn't one, on purpose. SOS is the owner's own clinic, saved on their phone so it works offline and during maintenance, or a clean empty state inviting them to add one. A PawCare-wide number standing in for a clinic we don't know could send somebody to the wrong place at 2am, so SQL rejects a sos section outright."],
  ["Credentials and secrets",
    "Brevo, cron, HMAC, RevenueCat and push keys live in Edge Function secrets. The panel shows integration status only, and no key ever comes through chat or a form here."],
  ["Row-level security, TOTP and break-glass",
    "Who can read a pet, the aal2 requirement, the four-hour break-glass cap and the append-only audit log are the walls, not knobs on the walls. Reminders staying free and records never being locked are checked in the validator precisely so no form can weaken them."],
  ["Email codes and sessions",
    "Supabase Auth owns OTP length, expiry and rate limits, plus JWT expiry. The otp rate-limit row still exists in the database and nothing reads it, so Trust & Safety doesn't offer it and a save carrying it gets refused."],
  ["Deadlines the law fixes",
    "GDPR's month and the ICO's 72 hours are computed by triggers. Nobody tunes them, including you."],
  ["Clinical and travel content",
    "The vaccine catalogue, symptom guides and country windows (rabies 21 days, certificate 10 days, tapeworm 24–120 hours) have a reviewed workflow in Reference Data with named reviewers. Content with provenance shouldn't become bare number boxes."],
  ["Retention rules",
    "They look like settings and aren't yet, because no job consumes them. Privacy shows them as the intended policy, labelled as not yet enforced, rather than offering an edit that purges nothing."],
  ["Engineering constants",
    "Cache lifetimes, the dose generation window, email attempts, signed-URL hours, upload sizes and anomaly thresholds stay in code. Several would break invariants if tuned between releases, and a threshold box invites silencing the safety queue instead of reading it."],
];

export function NotSettings() {
  return <>
    <Notice tone="lilac">
      <b>No control that does nothing.</b> A setting earned a box only when you might plausibly
      change it without a release <i>and</i> code reads it at runtime. These failed one half of
      that test or the other, so they&apos;re explained here instead of pretending to be controls.
    </Notice>
    <Grid cols={2}>
      {NOT_SETTINGS.map(([title, body]) => <Card key={title} title={title} accent="#8A7B6B">
        <p className="small" style={{ margin: 0 }}>{body}</p>
      </Card>)}
    </Grid>
  </>;
}

/** A version's differences from live, used by the history screen. */
export function versionChanges(version: ConfigVersionRow, published: ConfigVersionRow | undefined): SettingChange[] {
  if (!published || version.version === published.version) return [];
  return diffConfigs(published.config, version.config);
}
export { fieldFor };
