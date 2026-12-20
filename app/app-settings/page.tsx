"use client";
// App Settings: every number and sentence the owner can change without an
// app release, and nothing else. Edits accumulate across tabs as a patch of
// touched keys only — the bar at the bottom always says how many there are
// and where, and publishing shows the whole effect first. Tracking touched
// keys rather than a copy of the form matters: if the live version moves
// under you, untouched settings adopt the new values instead of quietly
// becoming changes that would revert somebody else's publish.
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  SETTING_FIELDS, changeWarnings, configValue, diffConfigs, fieldPath,
  validateConfig, withValue,
  type AppSettingsData, type SettingChange, type SettingValue, type SettingsPatch,
} from "@/lib/app-settings";
import { invalidate, qk, useQuery } from "@/lib/cache";
import { isDemoMode, repo } from "@/lib/repository";
import {
  ChangeTable, KillSwitches, NotSettings, SettingInput, fmtAt,
} from "@/components/app-settings";
import { Announcements } from "@/components/announcements";
import { SettingsHistory, StaleDraftWarning } from "@/components/settings-history";
import { Card, Grid, Loading, Modal, Notice, Page, Pill, Tabs, toast } from "@/components/ui";

type Tab = "contact" | "gate" | "announcements" | "paywall" | "links"
  | "reminders" | "trust" | "switches" | "history" | "never";

const TAB_LABELS: Record<Tab, string> = {
  contact: "Contact", gate: "App gate", announcements: "Announcements",
  paywall: "Free tier & paywall", links: "Links & invites",
  reminders: "Reminders", trust: "Trust & safety", switches: "Kill switches",
  history: "History & audit", never: "Not settings",
};

export default function AppSettingsPage() {
  const [tab, setTab] = useState<Tab>("contact");
  const { data, error } = useQuery(qk("app-settings"), () => repo().appSettings());

  // Read in an effect, never in a state initializer: the initializer runs
  // on the server, where there's no window, and the value would freeze.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("tab");
    if (wanted && wanted in TAB_LABELS) setTab(wanted as Tab);
  }, []);

  if (!data) return <Page title="App Settings"
    sub="What you can change without an app release."><Loading error={error} /></Page>;
  return <Editor data={data} tab={tab} setTab={setTab} />;
}

function Editor({ data, tab, setTab }: {
  data: AppSettingsData; tab: Tab; setTab: (t: Tab) => void;
}) {
  const published = data.versions.find((v) => v.status === "published");
  const [touched, setTouched] = useState<Record<string, SettingValue>>({});
  const [review, setReview] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"" | "draft" | "publish">("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const demo = isDemoMode();

  const next = useMemo(() => {
    if (!published) return null;
    let out = published.config;
    for (const [path, value] of Object.entries(touched)) {
      const [section, key] = path.split(".");
      out = withValue(out, section, key, value);
    }
    return out;
  }, [published, touched]);
  const changes = useMemo(
    () => (published && next ? diffConfigs(published.config, next) : []),
    [published, next]);
  const errors = useMemo(() => (next ? validateConfig(next, { demo }) : {}), [next, demo]);
  // Only errors the editor is responsible for block a publish, but a live
  // config that no longer validates blocks it in SQL too, so say which.
  const blocking = Object.entries(errors);
  const byTab = (t: Tab) => changes.filter((c) => c.field.tab === t).length;
  const warnings = next ? changeWarnings(changes, next) : [];

  if (!published || !next) return <Page title="App Settings">
    <Notice tone="red"><b>There&apos;s no published config.</b> The app would fall back to its
      bundled defaults, so this needs fixing before anything else here. The history is still
      below in the database; a draft can be published once one exists.</Notice>
  </Page>;

  const revert = (c: SettingChange) =>
    setTouched((t) => { const out = { ...t }; delete out[c.path]; return out; });

  async function save(publish: boolean) {
    const patch: SettingsPatch = {};
    for (const c of changes)
      (patch[c.field.section] ??= {})[c.field.key] = c.after;
    setBusy(publish ? "publish" : "draft"); setError("");
    try {
      const row = await repo().saveSettings(patch, note.trim(), publish);
      invalidate("app-settings"); invalidate("audit");
      invalidate("moderation-config"); invalidate("subscriptions");
      setTouched({}); setNote(""); setReview(false);
      toast(publish ? `Published as v${row.version}` : `Draft v${row.version} saved`,
        publish
          ? "SQL validated the whole config and wrote before and after to the audit log."
          : "Nothing owners see has changed. Publish it from History when you're ready.");
      setNotice(publish
        ? `Version ${row.version} is live. Database triggers use it immediately; the app picks it up from the published config, and a phone that's offline keeps its last good copy until it can fetch.`
        : `Draft v${row.version} is saved and the editor is back to what's live, because a draft is a snapshot rather than a document you keep editing. It's in History, where publishing it shows its full effect first.`);
      if (!publish) setTab("history");
    } catch (e) {
      // SQL names the offending key. Your changes stay exactly where they are.
      setError(e instanceof Error ? e.message : String(e));
    } finally { setBusy(""); }
  }

  const fieldsFor = (t: Tab) => SETTING_FIELDS.filter((f) => f.tab === t);
  const renderFields = (t: Tab, keys?: string[]) => (
    <div className="setting-grid">
      {fieldsFor(t).filter((f) => !keys || keys.includes(f.key)).map((field) => (
        <SettingInput key={fieldPath(field)} field={field}
          value={configValue(next, field.section, field.key)}
          published={configValue(published.config, field.section, field.key)}
          error={errors[fieldPath(field)]}
          onChange={(v) => setTouched((x) => ({ ...x, [fieldPath(field)]: v }))}
          onRevert={() => setTouched((x) => { const o = { ...x }; delete o[fieldPath(field)]; return o; })} />
      ))}
    </div>
  );

  const emptyContact = SETTING_FIELDS.filter((f) => f.tab === "contact"
    && configValue(published.config, f.section, f.key) == null);

  return <Page title="App Settings"
    sub={`Live version ${published.version}, published ${fmtAt(published.publishedAt)}. Change anything here and it lands without an app release — database triggers read it at once, and the app reads the published config. Every box below has code behind it.`}
    actions={<Link className="btn small" href="/legal">Legal Documents →</Link>}>

    {demo && <Notice tone="amber">
      <b>Demo data, real rules.</b> The contact details are <code>pawcare.example</code> on
      purpose and nothing here persists across a reload, but the bounds, the refusals and the
      draft/publish/rollback flow are the live ones. Live SQL refuses those placeholders
      outright, which is the one check demo skips.
    </Notice>}
    {next.app.maintenance_mode && published.config.app.maintenance_mode && <Notice tone="red">
      <b>Maintenance mode is on.</b> Owners are seeing “{published.config.app.maintenance_message}”.
      Scheduled reminders still fire and saved clinic numbers still show.
      {" "}<button className="btn small" onClick={() => setTab("gate")}>Turn it off</button>
    </Notice>}
    {notice && <Notice tone="teal">{notice}</Notice>}
    {tab !== "history" && <StaleDraftWarning data={data} onOpen={() => setTab("history")} />}

    <Tabs<Tab> value={tab} onChange={setTab}
      tabs={(Object.keys(TAB_LABELS) as Tab[]).map((key) => ({
        key,
        label: byTab(key) ? `${TAB_LABELS[key]} · ${byTab(key)} unsaved` : TAB_LABELS[key],
      }))} />

    {tab === "contact" && <>
      {!demo && emptyContact.length > 0 && <Notice tone="amber">
        <b>{emptyContact.length} of these {emptyContact.length === 1 ? "is" : "are"} still empty,
        and only you can fill {emptyContact.length === 1 ? "it" : "them"} in:</b>{" "}
        {emptyContact.map((f) => f.label.toLowerCase()).join(", ")}. Empty is the honest
        pre-launch value — the app says “not set yet” rather than inventing an address, and
        enforcement email holds in the outbox until a support address exists.
      </Notice>}
      <Card title="Who owners can reach" accent="#F07D1A">
        <p className="muted small" style={{ marginTop: 0 }}>
          Clearing a field is a real choice, not a missing key: it saves as empty and the app
          says so. What won&apos;t save is a placeholder dressed as real.
        </p>
        {renderFields("contact", ["support_email", "privacy_email", "support_hours", "website", "company_name", "company_address", "eu_representative"])}
      </Card>
      <div style={{ height: 16 }} />
      <Grid cols={2}>
        <Card title="Legal web copies" accent="#8B7CF6">
          <p className="muted small" style={{ marginTop: 0 }}>
            Optional mirrors only. The terms, privacy policy and refund policy owners actually
            read live in <Link href="/legal" style={{ fontWeight: 700, color: "#B85E08" }}>Legal
            Documents</Link>, versioned and gated on a solicitor check — the loose version labels
            and placeholder URLs that used to sit here are gone.
          </p>
          {renderFields("contact", ["terms_url", "privacy_url", "refund_url"])}
        </Card>
        <Card title="There's no SOS number here" accent="#D64545">
          <p className="small" style={{ marginTop: 0 }}>
            <b>On purpose, and SQL enforces it.</b> SOS is the owner&apos;s own clinic: the app saves
            one number per pet on their phone whenever a doctor loads, so a cold start into
            maintenance still shows it and it works with no network at all.
          </p>
          <p className="small muted" style={{ marginBottom: 0 }}>
            Somebody who hasn&apos;t added a clinic gets a clean empty state inviting them to add
            one. A PawCare-wide fallback number could send them to the wrong place at 2am, which
            is why <code>admin_save_settings()</code> rejects a <code>sos</code> section rather
            than storing one.
          </p>
        </Card>
      </Grid>
    </>}

    {tab === "gate" && <>
      <Notice tone="lilac">
        The gate acts on the freshest config a phone has, including the copy it persisted, so a
        cold start on a train still gets the right answer. Limits are different: they&apos;re
        advisory in the app and real in the database, which is why a stale phone can show a
        button the trigger then refuses with a reason written to be shown as-is.
      </Notice>
      <Card title="Maintenance and versions" accent="#D64545">{renderFields("gate")}</Card>
    </>}

    {tab === "announcements" && <Announcements items={data.announcements} appFetches={APP_FETCHES_ANNOUNCEMENTS} />}

    {tab === "paywall" && <>
      <Notice tone="lilac">
        <b>Apple and Google own the prices and the trial.</b> This panel displays the synced
        offering in Subscriptions and controls which products are offered; it doesn&apos;t set
        amounts, and there&apos;s no price or trial-days box anywhere because a box here would
        change nothing. What&apos;s genuinely yours is below: the limits a trigger enforces, and
        the words on the Premium screen.
      </Notice>
      <Card title="The free tier" accent="#3FA45B">
        <p className="muted small" style={{ marginTop: 0 }}>
          Reminders stay free and existing records are never locked. Those aren&apos;t settings —
          the validator pins both to true, so no draft, rollback or form can weaken them.
          Lowering a limit never deletes, hides or makes read-only anything that exists; the
          triggers only refuse a new active pet or a new person.
        </p>
        {renderFields("paywall", ["free_pet_limit", "free_other_people_limit", "premium_store_live"])}
        <div className="locked" style={{ marginTop: 6 }}>
          <b className="small">What an owner over a lowered limit reads</b>
          <p className="small muted" style={{ margin: "6px 0 0" }}>
            “Free now covers {next.paywall.free_pet_limit} active {next.paywall.free_pet_limit === 1 ? "pet" : "pets"},
            and you have 3. Nothing&apos;s been taken away — Milo, Luna and Pip and their records
            stay exactly as they are. You just can&apos;t add another active pet on free.” Never
            “3 of {next.paywall.free_pet_limit}”, as if they&apos;d done something wrong.
          </p>
        </div>
      </Card>
      <div style={{ height: 16 }} />
      <Grid cols={2}>
        <Card title="Paywall copy" accent="#EF7FA6">
          {renderFields("paywall", ["headline", "sub_copy", "show_lifetime", "annual_best_value"])}
        </Card>
        <Card title="How it reads" accent="#F07D1A">
          <div className="paywall-preview">
            <span className="pill orange">Premium</span>
            <h3 style={{ fontSize: 19, margin: "10px 0 6px" }}>{next.paywall.headline || "—"}</h3>
            <p className="small muted" style={{ marginTop: 0 }}>
              {next.paywall.sub_copy || "—"} Free covers {next.paywall.free_pet_limit} active{" "}
              {next.paywall.free_pet_limit === 1 ? "pet" : "pets"} and{" "}
              {next.paywall.free_other_people_limit === 0 ? "nobody else"
                : `${next.paywall.free_other_people_limit} other ${next.paywall.free_other_people_limit === 1 ? "person" : "people"}`}.
            </p>
            <div className="row">
              <Pill tone="neutral">Monthly</Pill>
              <Pill tone={next.paywall.annual_best_value ? "orange" : "neutral"}>
                Annual{next.paywall.annual_best_value ? " · best value" : ""}
              </Pill>
              {next.paywall.show_lifetime && <Pill tone="lilac">Lifetime</Pill>}
            </div>
            <p className="muted small" style={{ marginBottom: 0 }}>
              Amounts and any trial come from the store offering at runtime, so this preview
              deliberately doesn&apos;t print a price the panel doesn&apos;t own.
              {next.paywall.premium_store_live ? "" : " Premium isn't on sale yet, so the household limit isn't being enforced."}
            </p>
          </div>
        </Card>
      </Grid>
    </>}

    {tab === "links" && <>
      <Card title="Invites, sitter links and the public address" accent="#1FA8A0">
        <p className="muted small" style={{ marginTop: 0 }}>
          QR tags don&apos;t expire, deliberately, and there&apos;s no setting to make them. A tag
          that stops working because a number changed is a lost dog who doesn&apos;t get home.
        </p>
        {renderFields("links")}
      </Card>
    </>}

    {tab === "reminders" && <>
      <Notice tone="teal">
        <b>The reminder generator reads these on every run</b> and widens its horizon to fit the
        largest lead, so a 45-day insurance warning really says “renews in 45 days”. Doses, plan
        tasks, QR scans, sitter concerns and bonding dates have no lead time: they&apos;re due
        when they&apos;re due, or they just happened.
      </Notice>
      <Card title="When PawCare speaks up" accent="#E8B33C">{renderFields("reminders")}</Card>
    </>}

    {tab === "trust" && <>
      <Notice tone="lilac">
        <b>Deadlines don&apos;t move when a setting does.</b> A deadline is snapshotted when the
        promise is made — suspension end, appeal deadline, export window, refund dates, deletion
        date, fraud expiry — and every reader uses that snapshot. Shortening a number here shapes
        new decisions only; it can&apos;t tell somebody their window shrank. The bounds encode
        the law and the rules you approved, so some of these can only grow and one can only shrink.
      </Notice>
      <Card title="The twelve approved rules" accent="#8B7CF6">
        <p className="muted small" style={{ marginTop: 0 }}>
          Rate limits for the public doors live in Trust &amp; Safety, beside the blocks they
          produce. GDPR&apos;s month and the ICO&apos;s 72 hours aren&apos;t here at all, because
          triggers compute them and nobody tunes the law.
        </p>
        {renderFields("trust")}
      </Card>
    </>}

    {tab === "switches" && <KillSwitches flags={data.flags} ignored={data.ignoredFlagKeys} />}
    {tab === "history" && <SettingsHistory data={data} unsaved={changes.length} />}
    {tab === "never" && <NotSettings />}

    {/* Always present while anything is unsaved, whatever tab you're on —
        including the switches and announcements, which save on their own. */}
    {changes.length > 0 && <div className="change-bar" role="region" aria-label="Unsaved settings changes">
      <div style={{ minWidth: 0 }}>
        <b>{changes.length} unsaved change{changes.length === 1 ? "" : "s"}</b>
        <span className="muted small"> · {[...new Set(changes.map((c) => TAB_LABELS[c.field.tab as Tab]))].join(", ")}
          {blocking.length > 0 && <> · <span className="err">{blocking.length} problem{blocking.length === 1 ? "" : "s"} to fix</span></>}
        </span>
        <div className="muted small">
          {changes.slice(0, 3).map((c) => c.field.label).join(" · ")}
          {changes.length > 3 ? ` · and ${changes.length - 3} more` : ""} — nothing is live until you publish.
        </div>
      </div>
      <div className="row" style={{ flex: "none" }}>
        <button className="btn small" onClick={() => { setTouched({}); setError(""); }}>Discard all</button>
        <button className="btn primary" onClick={() => { setError(""); setReview(true); }}>
          Review all {changes.length} &amp; publish
        </button>
      </div>
    </div>}

    {review && <Modal wide title={`${changes.length} change${changes.length === 1 ? "" : "s"} to v${published.version}`}
      onClose={() => setReview(false)}>
      <p className="small muted" style={{ marginTop: 0 }}>
        This is the whole effect, across every tab you touched. Publishing sends exactly these
        keys as a patch, SQL merges them over what&apos;s live and validates the complete config,
        and the audit log keeps before and after.
      </p>
      {warnings.map((w) => <Notice key={w} tone="amber">{w}</Notice>)}
      {blocking.length > 0 && <Notice tone="red">
        <b>SQL would refuse this.</b>
        <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
          {blocking.map(([path, message]) => <li key={path}><code>{path}</code> — {message}</li>)}
        </ul>
      </Notice>}
      {error && <Notice tone="red"><b>The database refused that.</b> {error} Your changes are still here.</Notice>}
      <ChangeTable changes={changes} onRevert={revert} />
      <div className="field" style={{ marginTop: 14 }}>
        <label htmlFor="set-note">Why is this changing? (required — history should say why)</label>
        <input id="set-note" value={note} onChange={(e) => setNote(e.target.value)}
          placeholder="e.g. Support inbox is staffed, so the address and hours are real now" />
      </div>
      <div className="row">
        <button className="btn primary" disabled={Boolean(busy) || !note.trim() || blocking.length > 0 || !changes.length}
          onClick={() => void save(true)}>
          {busy === "publish" ? "Publishing…" : `Publish all ${changes.length}`}
        </button>
        <button className="btn" disabled={Boolean(busy) || !note.trim() || blocking.length > 0 || !changes.length}
          onClick={() => void save(false)}>
          {busy === "draft" ? "Saving…" : "Save as a draft instead"}
        </button>
        <button className="btn" onClick={() => setReview(false)}>Keep editing</button>
      </div>
      <p className="muted small" style={{ marginBottom: 0 }}>
        A draft is a snapshot of the whole config. If somebody publishes before you come back to
        it, the history screen will call it stale and show what publishing it would take back.
      </p>
    </Modal>}
  </Page>;
}

/** Checked against the Flutter source rather than assumed (20 Dec): the app
 *  fetches announcements after sign-in, applies its own version bounds, and
 *  SettingsBanners renders them above the tabs — dismissible per id, critical
 *  ones held for the session. So a published announcement really does reach
 *  owners inside its window, once that build is in their hands. */
const APP_FETCHES_ANNOUNCEMENTS = true;
