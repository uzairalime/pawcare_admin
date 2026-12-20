"use client";
// Announcements: real rows, a real RPC, and an honest caveat about the app.
// get_active_announcements() serves published rows inside their window and
// nothing promotes a `scheduled` row, so the window is the schedule here.
import { useState } from "react";
import { ANNOUNCEMENT_SEVERITIES, announcementState, checkAnnouncement } from "@/lib/app-settings";
import { invalidate } from "@/lib/cache";
import { repo } from "@/lib/repository";
import type { Announcement } from "@/lib/types";
import { Card, Empty, Grid, Notice, Pill, fmtDate, toast } from "./ui";
import { CountryChips } from "./global-ui";

type Draft = Omit<Announcement, "id"> & { id?: string };
const blank = (): Draft => ({
  title: "", body: "", severity: "info", countries: ["GB", "IE"],
  minAppVersion: null, maxAppVersion: null, linkUrl: null,
  starts: new Date().toISOString().slice(0, 10), ends: "", status: "draft",
});

export function Announcements({ items, appFetches }: { items: Announcement[]; appFetches: boolean }) {
  const [draft, setDraft] = useState<Draft>(blank);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const state = announcementState({ ...draft, id: draft.id ?? "new" });

  async function save() {
    setBusy(true); setError("");
    try {
      checkAnnouncement(draft);
      await repo().saveAnnouncement(draft);
      invalidate("app-settings"); invalidate("audit");
      toast("Announcement saved", draft.status === "published"
        ? appFetches
          ? `Published. Owners in ${draft.countries.length ? draft.countries.join(" and ") : "every launch country"} get it inside its window.`
          : "Published in the database. The app doesn't fetch announcements yet, so nobody sees it until that build lands."
        : `Saved as ${draft.status}. Nothing is served from a ${draft.status} row.`);
      setDraft(blank());
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  return <>
    {!appFetches && <Notice tone="amber">
      <b>These save for real, and owners can&apos;t see them yet.</b> The table, the window, the
      severity and <code>get_active_announcements()</code> all exist, but the app has never fetched
      them — the banner is app work in the same contract, not something this panel can switch on.
      Write and schedule here by all means; just don&apos;t rely on an announcement to tell owners
      anything urgent until that build is in their hands. Maintenance mode does reach them.
    </Notice>}
    {appFetches && <Notice tone="teal">
      <b>These reach owners now.</b> The app fetches announcements after sign-in, applies its
      own version bounds, and shows them above the tabs — dismissible one by one, with critical
      ones held for the session. That holds for builds carrying the banner, so an announcement
      still isn&apos;t the way to reach somebody on an old build; maintenance mode is.
    </Notice>}
    <Notice tone="lilac">
      Announcements are in-app cards with a country and a window. They aren&apos;t push
      notifications, they never compete with a dose reminder, and marketing sends live under
      Messaging behind consent and an approver. <b>Publishing with a future start date is how
      you schedule one</b> — the database has a <code>scheduled</code> status, but no job promotes
      it and the RPC never serves it, so offering it would be a button that does nothing.
    </Notice>
    {error && <Notice tone="red"><b>That didn&apos;t save.</b> {error}</Notice>}

    <Card title={draft.id ? `Edit “${draft.title || "announcement"}”` : "New announcement"} accent="#e2620f">
      {items.length > 0 && <div className="row" style={{ marginBottom: 12 }}>
        {items.map((a) => <button key={a.id} className="btn small"
          onClick={() => { setDraft({ ...a }); setError(""); }}>Edit “{a.title}”</button>)}
        {draft.id && <button className="btn small" onClick={() => setDraft(blank())}>Start a new one</button>}
      </div>}
      <Grid cols={2}>
        <div className="field"><label htmlFor="an-title">Title</label>
          <input id="an-title" value={draft.title} placeholder="Travel countdown is live"
            onChange={(e) => set({ title: e.target.value })} /></div>
        <div className="field"><label htmlFor="an-sev">Severity</label>
          <select id="an-sev" value={draft.severity}
            onChange={(e) => set({ severity: e.target.value as Announcement["severity"] })}>
            {ANNOUNCEMENT_SEVERITIES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
          <div className="muted small" style={{ marginTop: 4 }}>
            Critical stays up for the session, so save it for something owners genuinely must not miss.
          </div></div>
      </Grid>
      <div className="field"><label htmlFor="an-body">Body</label>
        <textarea id="an-body" rows={3} value={draft.body} onChange={(e) => set({ body: e.target.value })}
          placeholder="Plan GB and EU trips from real vaccine dates, with the certificate window worked out for you." /></div>
      <Grid cols={2}>
        <div className="field"><label>Countries</label>
          <CountryChips value={draft.countries} onChange={(v) => set({ countries: v })} everywhere />
          <div className="muted small" style={{ marginTop: 4 }}>Codes come from the countries registry; there isn&apos;t a free-text box to invent one.</div></div>
        <div className="field"><label htmlFor="an-link">Link (optional)</label>
          <input id="an-link" type="url" placeholder="https://…" value={draft.linkUrl ?? ""}
            onChange={(e) => set({ linkUrl: e.target.value.trim() ? e.target.value : null })} /></div>
      </Grid>
      <Grid cols={2}>
        <div className="field"><label htmlFor="an-starts">Window opens</label>
          <input id="an-starts" type="date" value={draft.starts} onChange={(e) => set({ starts: e.target.value })} /></div>
        <div className="field"><label htmlFor="an-ends">Window closes (optional)</label>
          <input id="an-ends" type="date" value={draft.ends} onChange={(e) => set({ ends: e.target.value })} />
          <div className="muted small" style={{ marginTop: 4 }}>Empty means it stays until you archive it. Announcements that never expire become wallpaper.</div></div>
      </Grid>
      <Grid cols={2}>
        <div className="field"><label htmlFor="an-min">Only builds from</label>
          <input id="an-min" placeholder="Any build" value={draft.minAppVersion ?? ""}
            onChange={(e) => set({ minAppVersion: e.target.value.trim() ? e.target.value : null })} /></div>
        <div className="field"><label htmlFor="an-max">Only builds up to</label>
          <input id="an-max" placeholder="Any build" value={draft.maxAppVersion ?? ""}
            onChange={(e) => set({ maxAppVersion: e.target.value.trim() ? e.target.value : null })} />
          <div className="muted small" style={{ marginTop: 4 }}>The app applies its own version bounds, because it knows its own semver.</div></div>
      </Grid>

      <div className="row" style={{ marginTop: 6 }}>
        <span className="muted small"><b>Status</b></span>
        {([["draft", "Draft"], ["published", "Published"], ["archived", "Archived"]] as const).map(([v, label]) => (
          <button key={v} type="button" className={`btn small${draft.status === v ? " primary" : ""}`}
            onClick={() => set({ status: v })}>{label}</button>
        ))}
        <Pill tone={state.tone}>{state.label}</Pill>
      </div>
      {draft.status === "scheduled" && <p className="err" style={{ marginTop: 8 }}>
        This row is <code>scheduled</code> in the database, which the RPC never serves. Publish it
        with its window instead.
      </p>}
      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn primary" disabled={busy || !draft.title.trim() || !draft.body.trim() || !draft.starts}
          onClick={() => void save()}>{busy ? "Saving…" : draft.id ? "Save changes" : "Save announcement"}</button>
        <span className="muted small">Saves immediately — announcements aren&apos;t part of a config draft.</span>
      </div>
    </Card>
    <div style={{ height: 16 }} />
    {items.length ? <Grid cols={2}>
      {items.map((a) => {
        const st = announcementState(a);
        return <Card key={a.id} title={a.title}
          accent={a.severity === "critical" ? "#D64545" : st.key === "live" ? "#3FA45B" : "#E8B33C"}>
          <p style={{ marginTop: 0 }}>{a.body}</p>
          <div className="row">
            <Pill tone={st.tone}>{st.label}</Pill>
            <Pill tone={a.severity === "critical" ? "red" : a.severity === "warning" ? "amber" : "lilac"}>{a.severity}</Pill>
            {a.countries.length ? a.countries.map((c) => <Pill key={c} tone="teal">{c}</Pill>)
              : <Pill tone="neutral">Everywhere</Pill>}
            {(a.minAppVersion || a.maxAppVersion) &&
              <Pill tone="neutral">builds {a.minAppVersion ?? "any"} – {a.maxAppVersion ?? "any"}</Pill>}
          </div>
          <p className="muted small" style={{ marginBottom: 0 }}>
            {fmtDate(a.starts)} → {a.ends ? fmtDate(a.ends) : "no end date"}
            {a.linkUrl ? <> · <a href={a.linkUrl} target="_blank" rel="noreferrer" style={{ fontWeight: 700, color: "#B85E08" }}>{a.linkUrl}</a></> : null}
          </p>
        </Card>;
      })}
    </Grid> : <Empty text="No announcements yet. The first one worth writing is probably the launch one." />}
  </>;
}
