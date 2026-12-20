"use client";
// Legal Documents: terms, privacy and refund as versioned Markdown with
// acceptances. Publishing is gated in SQL on a dated solicitor check, no
// placeholders, and a summary for a material change — this screen explains
// that gate beside the draft and never tries to route around it. Nothing
// here invents clauses to look finished, either: a new draft starts from
// the published text or from nothing.
import Link from "next/link";
import { useState } from "react";
import { invalidate, qk, useQuery } from "@/lib/cache";
import {
  LEGAL_BLURB, checkLegalDraft, gateClear, placeholdersIn, publishedOf, publishGate,
  type LegalData, type LegalDocument, type LegalDraftInput, type LegalKey, type LegalVersion,
} from "@/lib/legal";
import { isDemoMode, repo } from "@/lib/repository";
import { AuditList, fmtAt } from "@/components/app-settings";
import { Markdown } from "@/components/markdown";
import { Card, Empty, Grid, Loading, Modal, Notice, Page, Pill, Table, Toggle, fmtDate, toast } from "@/components/ui";

const fromVersion = (v: LegalVersion): LegalDraftInput => ({
  documentKey: v.documentKey, versionLabel: v.versionLabel, bodyMarkdown: v.bodyMarkdown,
  summaryOfChanges: v.summaryOfChanges, isMaterial: v.isMaterial,
  solicitorChecked: v.solicitorChecked, solicitorCheckedOn: v.solicitorCheckedOn,
  versionId: v.id,
});

export default function LegalPage() {
  const { data, error } = useQuery(qk("legal"), () => repo().legal());
  const [key, setKey] = useState<LegalKey>("terms");
  // Drafts in progress, kept per draft (or per document for a new one), so
  // looking at the refund policy doesn't throw away an afternoon of terms.
  const [forms, setForms] = useState<Record<string, LegalDraftInput>>({});
  const [selection, setSelection] = useState<Record<string, string>>({});

  if (!data) return <Page title="Legal Documents"
    sub="Terms, privacy and refund, versioned."><Loading error={error} /></Page>;
  const doc = data.documents.find((d) => d.key === key) ?? data.documents[0];
  if (!doc) return <Page title="Legal Documents"><Empty text="No legal documents exist in the database yet." /></Page>;

  return <Page title="Legal Documents"
    sub="The text owners actually read, versioned per document and accepted per person. Drafts edit in place because nobody has seen them; published text never changes, which is what makes an acceptance mean something."
    actions={<Link className="btn small" href="/app-settings?tab=contact">Legal web copies →</Link>}>
    {isDemoMode() && <Notice tone="amber">
      <b>Demo data, real gate.</b> The published terms say they&apos;re demo text in so many words,
      privacy isn&apos;t written, and the refund draft still carries its brackets — so you can see
      a published document, an acceptance count and a refusal without anybody inventing clauses
      that look real. Nothing persists across a reload.
    </Notice>}
    <Overview data={data} active={doc.key} onPick={setKey}
      dirty={Object.keys(forms).length > 0} />
    <DocumentEditor key={doc.key} doc={doc} data={data}
      forms={forms} setForms={setForms}
      selected={selection[doc.key]} setSelected={(id) => setSelection((s) => ({ ...s, [doc.key]: id }))} />
  </Page>;
}

function Overview({ data, active, onPick, dirty }: {
  data: LegalData; active: LegalKey; onPick: (k: LegalKey) => void; dirty: boolean;
}) {
  const unpublished = data.documents.filter((d) => !publishedOf(d));
  return <>
    {unpublished.length > 0 && !isDemoMode() && <Notice tone="amber">
      <b>{unpublished.map((d) => d.title.toLowerCase()).join(" and ")}{" "}
      {unpublished.length === 1 ? "isn't" : "aren't"} published.</b> The app says exactly that —
      “still in early access, and we&apos;ll ask you to read them here before launch” — rather
      than showing a blank page or a placeholder link. What&apos;s missing is real text and a
      UK/Irish solicitor check, and neither is something this panel should make up.
    </Notice>}
    <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))" }}>
      {data.documents.map((d) => {
        const published = publishedOf(d);
        const drafts = d.versions.filter((v) => v.status === "draft");
        return <button key={d.key} type="button" onClick={() => onPick(d.key)}
          className={`legal-card${active === d.key ? " on" : ""}`} aria-pressed={active === d.key}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <b style={{ fontFamily: "Nunito", fontSize: 16 }}>{d.title}</b>
            <Pill tone={published ? "green" : "amber"}>{published ? `v${published.versionLabel}` : "Not published"}</Pill>
          </div>
          <p className="muted small" style={{ margin: "7px 0 0", textAlign: "left" }}>
            {published
              ? `Published ${fmtDate(published.publishedAt)} · ${published.isMaterial ? "material" : "minor"} · solicitor checked ${fmtDate(published.solicitorCheckedOn)}`
              : drafts.length
                ? `${drafts.length} draft${drafts.length === 1 ? "" : "s"}, none of them publishable yet`
                : "No drafts yet"}
          </p>
          <p className="small" style={{ margin: "7px 0 0", textAlign: "left" }}>
            {d.requiresAcceptance
              ? <><b>{d.acceptedCurrent}</b> accepted the current version · <b>{d.acceptedEver}</b> ever</>
              : <span className="muted">No acceptance — it&apos;s a promise PawCare makes</span>}
            {drafts.length > 0 && published ? <span className="muted"> · {drafts.length} draft waiting</span> : null}
          </p>
        </button>;
      })}
    </div>
    {dirty && <p className="muted small" style={{ marginTop: -6 }}>
      Unsaved draft edits are kept while you look at another document. They aren&apos;t in the
      database until you save the draft, so a reload would lose them.
    </p>}
  </>;
}

function DocumentEditor({ doc, data, forms, setForms, selected, setSelected }: {
  doc: LegalDocument; data: LegalData;
  forms: Record<string, LegalDraftInput>;
  setForms: (f: Record<string, LegalDraftInput> | ((x: Record<string, LegalDraftInput>) => Record<string, LegalDraftInput>)) => void;
  selected?: string; setSelected: (id: string) => void;
}) {
  const published = publishedOf(doc);
  const [mode, setMode] = useState<"write" | "preview">("write");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<"" | "save" | "publish">("");
  const [confirm, setConfirm] = useState(false);

  // Default to the newest draft, because that's the work in progress; a
  // published-only document opens on what owners read.
  const fallback = doc.versions.find((v) => v.status === "draft") ?? published ?? doc.versions[0];
  const currentId = selected ?? fallback?.id ?? `new:${doc.key}`;
  const saved = doc.versions.find((v) => v.id === currentId);
  const isNew = currentId.startsWith("new:");
  const form: LegalDraftInput = forms[currentId] ?? (saved ? fromVersion(saved) : {
    documentKey: doc.key, versionLabel: "", bodyMarkdown: "",
    summaryOfChanges: null, isMaterial: true, solicitorChecked: false,
    solicitorCheckedOn: null, versionId: null,
  });
  const editable = isNew || saved?.status === "draft";
  const dirty = Boolean(forms[currentId])
    && (isNew || JSON.stringify(forms[currentId]) !== JSON.stringify(saved ? fromVersion(saved) : null));
  const gate = publishGate(form, doc);
  const clear = gateClear(gate);

  const set = (patch: Partial<LegalDraftInput>) =>
    setForms((f) => ({ ...f, [currentId]: { ...form, ...patch } }));
  const forget = (id: string) => setForms((f) => { const o = { ...f }; delete o[id]; return o; });

  function startDraft(from: "published" | "blank") {
    const id = `new:${doc.key}`;
    setForms((f) => ({ ...f, [id]: {
      documentKey: doc.key,
      versionLabel: "",
      bodyMarkdown: from === "published" && published ? published.bodyMarkdown : "",
      summaryOfChanges: null, isMaterial: true,
      // A new version hasn't been checked, however thoroughly the last one was.
      solicitorChecked: false, solicitorCheckedOn: null, versionId: null,
    } }));
    setSelected(id); setMode("write"); setError(""); setNotice("");
  }

  async function save() {
    setBusy("save"); setError(""); setNotice("");
    try {
      checkLegalDraft(form);
      const row = await repo().saveLegalDraft(form);
      forget(currentId);
      invalidate("legal"); invalidate("audit");
      setSelected(row.id);
      toast(`Draft v${row.version} saved`, "Drafts edit in place, because nobody has seen this one yet.");
      setNotice(`Draft v${row.version} (“${row.versionLabel}”) is saved. Owners still read ${published ? `version ${published.versionLabel}` : "“not published yet”"} until you publish.`);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(""); }
  }

  async function publish() {
    if (!saved) return;
    setBusy("publish"); setError(""); setNotice("");
    try {
      const row = await repo().publishLegal(saved.id);
      invalidate("legal"); invalidate("audit");
      setConfirm(false);
      toast(`${doc.title} ${row.versionLabel} published`,
        !doc.requiresAcceptance ? "Owners read it in the app; nobody has to tap anything."
        : row.isMaterial ? "Material, so owners get the summary and accept again — without records, SOS or export being blocked."
        : "Minor, so it simply becomes the current text and nobody gets gated for a comma.");
      setNotice(`Version ${row.versionLabel} is live. The previous version is superseded rather than deleted, so every acceptance still points at the exact text that person read.`);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setConfirm(false); }
    finally { setBusy(""); }
  }

  return <>
    {error && <Notice tone="red"><b>That didn&apos;t go through.</b> {error}</Notice>}
    {notice && <Notice tone="teal">{notice}</Notice>}

    <Grid cols={2}>
      <Card title={doc.title} accent="#F07D1A">
        <p className="small" style={{ marginTop: 0 }}>{LEGAL_BLURB[doc.key]}</p>
        <div className="stat-list">
          <div><span>Published</span><b>{published ? published.versionLabel : "—"}</b></div>
          <div><span>Drafts</span><b>{doc.versions.filter((v) => v.status === "draft").length}</b></div>
          <div><span>Accepted current</span><b>{doc.requiresAcceptance ? doc.acceptedCurrent : "n/a"}</b></div>
          <div><span>Accepted ever</span><b>{doc.requiresAcceptance ? doc.acceptedEver : "n/a"}</b></div>
        </div>
        <p className="muted small" style={{ marginBottom: 0 }}>
          {doc.requiresAcceptance
            ? "Counts come from admin_legal_summary, which deliberately doesn't open who accepted what to anybody who doesn't need it. A person's own acceptance shows in their app and their export."
            : "No acceptances to count: the app shows this document and never gates on it."}
        </p>
      </Card>
      <Card title="Versions" accent="#8B7CF6">
        {doc.versions.length ? <Table head={["Version", "Status", "Kind", "Solicitor", ""]}>
          {doc.versions.map((v) => <tr key={v.id} style={v.id === currentId ? { background: "#FFF3E4" } : undefined}>
            <td><b>{v.versionLabel}</b>
              <div className="muted small">v{v.version} · {v.bodyMarkdown.length.toLocaleString()} chars
                {forms[v.id] ? " · unsaved edits" : ""}</div>
              <div className="muted small">{v.publishedAt ? `published ${fmtDate(v.publishedAt)}` : `created ${fmtDate(v.createdAt)}`} · {v.createdBy}</div></td>
            <td><Pill tone={v.status === "published" ? "green" : v.status === "draft" ? "amber" : "neutral"}>{v.status}</Pill>
              {placeholdersIn(v.bodyMarkdown).length > 0 && <div style={{ marginTop: 4 }}><Pill tone="red">Placeholders</Pill></div>}</td>
            <td><Pill tone={v.isMaterial ? "lilac" : "neutral"}>{v.isMaterial ? "Material" : "Minor"}</Pill></td>
            <td className="small">{v.solicitorChecked
              ? <span style={{ color: "var(--green)", fontWeight: 700 }}>✓ {fmtDate(v.solicitorCheckedOn)}</span>
              : <span className="muted">Not checked</span>}</td>
            <td><button className="btn small" onClick={() => { setSelected(v.id); setMode(v.status === "draft" ? "write" : "preview"); setError(""); }}>
              {v.status === "draft" ? "Edit" : "Read"}
            </button></td>
          </tr>)}
        </Table> : <Empty text="No versions yet." />}
        <div className="row" style={{ marginTop: 12 }}>
          {published && <button className="btn small primary" onClick={() => startDraft("published")}>
            New draft from {published.versionLabel}
          </button>}
          <button className="btn small" onClick={() => startDraft("blank")}>
            {published ? "New draft from nothing" : "Start a draft"}
          </button>
          {forms[`new:${doc.key}`] && !isNew &&
            <button className="btn small" onClick={() => setSelected(`new:${doc.key}`)}>Back to the unsaved draft</button>}
        </div>
        <p className="muted small" style={{ marginBottom: 0 }}>
          A new draft starts from the published text or from an empty page. It never starts from
          invented clauses, and its solicitor check starts unticked however thoroughly the last
          version was read.
        </p>
      </Card>
    </Grid>

    <Card title={isNew ? `New ${doc.title.toLowerCase()} draft`
      : `${saved?.status === "draft" ? "Draft" : saved?.status === "published" ? "Published" : "Superseded"} · ${form.versionLabel || "unlabelled"}`}
      accent={editable ? "#1FA8A0" : "#8A7B6B"}>
      {!editable && <Notice tone="lilac">
        <b>Read-only, because people accepted this exact text.</b> Changing it means a new
        version — start a draft from it above and the history stays honest.
        {saved?.summaryOfChanges ? <> Summary owners were shown: “{saved.summaryOfChanges}”</> : null}
      </Notice>}
      {editable && <>
        <Grid cols={2}>
          <div className="field"><label htmlFor="legal-label">Version label</label>
            <input id="legal-label" value={form.versionLabel} placeholder="1.0"
              onChange={(e) => set({ versionLabel: e.target.value })} />
            <div className="muted small" style={{ marginTop: 4 }}>
              Owners see “Version {form.versionLabel.trim() || "…"}”, and labels are unique per
              document so an acceptance points at exactly one text.
            </div></div>
          <div className="field"><label>What kind of change is this?</label>
            <div className="row">
              <button type="button" className={`btn small${form.isMaterial ? " primary" : ""}`}
                onClick={() => set({ isMaterial: true })}>Material</button>
              <button type="button" className={`btn small${!form.isMaterial ? " primary" : ""}`}
                onClick={() => set({ isMaterial: false })}>Minor</button>
            </div>
            <div className="muted small" style={{ marginTop: 6 }}>
              {!doc.requiresAcceptance
                ? "This document isn't accepted, so the distinction is for the history: material means the promise itself moved."
                : form.isMaterial
                  ? published
                    ? "Owners get a re-acceptance sheet after sign-in, summary first and full text one tap away. It won't block records, SOS or export."
                    : "The first published version is material by nature: owners who've never accepted it will be asked."
                  : "A typo or a clearer sentence. It becomes the current text and nobody gets gated for a comma. If the meaning moved at all, it's material."}
            </div></div>
        </Grid>
        <div className="field">
          <label htmlFor="legal-summary">Summary of changes{form.isMaterial && published ? " (required for a material change)" : ""}</label>
          <textarea id="legal-summary" rows={2} value={form.summaryOfChanges ?? ""}
            placeholder="In plain words: what changed, and what it means for an owner."
            onChange={(e) => set({ summaryOfChanges: e.target.value || null })} />
          <div className="muted small" style={{ marginTop: 4 }}>
            This is what owners read before accepting again, so write it for them rather than for
            the changelog. {(form.summaryOfChanges ?? "").length}/2,000 characters.
          </div>
        </div>
      </>}

      <div className="row" style={{ justifyContent: "space-between", margin: "6px 0 10px" }}>
        <span className="row">
          {(["write", "preview"] as const).map((m) => (
            <button key={m} type="button" disabled={m === "write" && !editable}
              className={`btn small${mode === m ? " primary" : ""}`} onClick={() => setMode(m)}>
              {m === "write" ? "Markdown" : "Preview"}
            </button>
          ))}
          {dirty && <Pill tone="orange">Unsaved edits</Pill>}
        </span>
        <span className="muted small">{form.bodyMarkdown.length.toLocaleString()} / 200,000 characters</span>
      </div>
      {mode === "write" && editable
        ? <textarea className="legal-editor" value={form.bodyMarkdown} rows={24} spellCheck
            aria-label={`${doc.title} Markdown`}
            placeholder={"# PawCare terms of service\n\nPaste the solicitor-checked text here, in Markdown."}
            onChange={(e) => set({ bodyMarkdown: e.target.value })} />
        : <div className="legal-preview">
            {form.bodyMarkdown.trim() ? <Markdown source={form.bodyMarkdown} />
              : <Empty text="Nothing to preview yet." />}
          </div>}
      <p className="muted small">
        The preview is a reading aid, not a second renderer to keep in sync — the app owns how
        owners finally read this, caches the last good copy for offline and maintenance, and
        shows the version label with the day it published.
      </p>

      {editable && <>
        <div className="gate">
          <h3 style={{ marginTop: 0 }}>The publish gate</h3>
          <p className="muted small" style={{ marginTop: 0 }}>
            SQL checks all of this in <code>admin_publish_legal()</code>. The panel shows it here
            so a refusal is never a surprise, and there&apos;s no override on either side.
          </p>
          {gate.map((item) => <div key={item.label} className="gate-row">
            <span className={`gate-mark${item.ok ? " ok" : ""}`}>{item.ok ? "✓" : "!"}</span>
            <div><b className="small">{item.label}</b>
              <div className="muted small">{item.detail}</div></div>
          </div>)}
          <div className="row" style={{ marginTop: 14, alignItems: "flex-end" }}>
            <Toggle on={form.solicitorChecked}
              label="A UK/Irish solicitor has checked this text"
              onChange={(v) => set({ solicitorChecked: v, solicitorCheckedOn: v ? form.solicitorCheckedOn : null })} />
            {form.solicitorChecked && <span className="field" style={{ margin: 0, minWidth: 190 }}>
              <label htmlFor="legal-checked-on">Date of the check</label>
              <input id="legal-checked-on" type="date" value={form.solicitorCheckedOn ?? ""}
                max={new Date().toISOString().slice(0, 10)}
                onChange={(e) => set({ solicitorCheckedOn: e.target.value || null })} />
            </span>}
          </div>
          <p className="muted small" style={{ marginBottom: 0 }}>
            Ticking this is a statement of fact, and the audit log keeps it with the date. If the
            check is booked rather than done, leave it unticked — the draft waits happily.
          </p>
        </div>

        <div className="row" style={{ marginTop: 16 }}>
          <button className="btn primary" disabled={Boolean(busy) || !form.versionLabel.trim() || !form.bodyMarkdown.trim()}
            onClick={() => void save()}>
            {busy === "save" ? "Saving…" : isNew ? "Save this draft" : "Save draft changes"}
          </button>
          <button className="btn" disabled={Boolean(busy) || !saved || dirty || !clear}
            title={!saved ? "Save the draft first — publishing acts on a saved version"
              : dirty ? "Save your edits first, so what publishes is what you're reading"
              : !clear ? "The gate above says what's missing" : undefined}
            onClick={() => setConfirm(true)}>
            Publish this version
          </button>
          {dirty && <button className="btn small" onClick={() => forget(currentId)}>
            {isNew ? "Throw this draft away" : "Discard unsaved edits"}
          </button>}
          <span className="muted small">
            {!saved ? "Save it first: publishing acts on a saved version, so the text owners get is the text in the database."
              : dirty ? "Save your edits before publishing, so what goes live is what you're reading."
              : !clear ? "Publishing stays off until the gate clears. SQL would refuse it anyway, and it would be right."
              : "The gate is clear. Publishing still asks you to confirm what owners will experience."}
          </span>
        </div>
      </>}
    </Card>
    <div style={{ height: 16 }} />
    <Card title="Audit — legal drafts and publishes" accent="#1FA8A0">
      <p className="muted small" style={{ marginTop: 0 }}>
        The log records the version, whether it was material, the solicitor-check date and how
        long the text was — not the text itself. It proves what changed; it isn&apos;t a second
        copy of three policies.
      </p>
      <AuditList entries={data.audit} note={data.auditNote}
        empty="Nothing yet. Saving or publishing a draft lands here immediately." />
    </Card>

    {confirm && saved && <Modal wide title={`Publish ${doc.title.toLowerCase()} ${saved.versionLabel}?`}
      onClose={() => setConfirm(false)}>
      <Notice tone={saved.isMaterial && doc.requiresAcceptance ? "amber" : "teal"}>
        {!doc.requiresAcceptance
          ? <><b>Owners read this in the app straight away, and nobody has to tap anything.</b> If
              the goodwill window in the text and the one in App Settings disagree, the written
              promise is the one that counts.</>
          : saved.isMaterial
            ? <><b>Material, so owners will be asked to accept again</b> — the summary first, the
                full text one tap away. Somebody who won&apos;t accept still keeps their records,
                SOS and export; new writes are the only thing a gate may hold.</>
            : <><b>Minor, so this simply becomes the current text.</b> Nobody gets a sheet, and
                existing acceptances stand.</>}
      </Notice>
      <div className="kv">
        <span>Version</span><b>{saved.versionLabel} (v{saved.version})</b>
        <span>Replaces</span><span>{published ? `${published.versionLabel}, published ${fmtAt(published.publishedAt)}` : "Nothing — this is the first published version"}</span>
        <span>Solicitor check</span><span>{fmtDate(saved.solicitorCheckedOn)}</span>
        <span>Summary owners read</span><span>{saved.summaryOfChanges ?? "—"}</span>
        <span>Length</span><span>{saved.bodyMarkdown.length.toLocaleString()} characters</span>
      </div>
      <p className="small muted">
        Published text can&apos;t be edited afterwards. A mistake means another version, which is
        the point: an acceptance has to keep pointing at the words that person actually read.
      </p>
      <div className="row">
        <button className="btn primary" disabled={Boolean(busy)} onClick={() => void publish()}>
          {busy === "publish" ? "Publishing…" : `Yes, publish ${saved.versionLabel}`}
        </button>
        <button className="btn" onClick={() => setConfirm(false)}>Cancel</button>
      </div>
    </Modal>}
  </>;
}
