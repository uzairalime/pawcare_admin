"use client";
// Version history, the stale-draft trap, and the audit log. A draft carries
// the whole config as it was when somebody saved it, so publishing one that
// predates the current live version quietly reverts everything published
// since — the screen says that in red, with the exact settings it would
// take back, instead of offering a cheerful Publish button.
import { Fragment, useState } from "react";
import type { AppSettingsData, ConfigVersionRow } from "@/lib/app-settings";
import { invalidate } from "@/lib/cache";
import { isDemoMode, repo } from "@/lib/repository";
import { AuditList, ChangeTable, fmtAt, versionChanges } from "./app-settings";
import { Card, Modal, Notice, Pill, Table, toast } from "./ui";

const isStale = (v: ConfigVersionRow, published?: ConfigVersionRow) =>
  v.status === "draft" && Boolean(published?.publishedAt)
  && Date.parse(v.createdAt) < Date.parse(published!.publishedAt!);

export function StaleDraftWarning({ data, onOpen }: { data: AppSettingsData; onOpen?: () => void }) {
  const published = data.versions.find((v) => v.status === "published");
  const stale = data.versions.filter((v) => isStale(v, published));
  if (!stale.length) return null;
  return <Notice tone="amber">
    <b>{stale.length === 1 ? `Draft v${stale[0].version} is stale` : `${stale.length} drafts are stale`}.</b>{" "}
    {stale.length === 1 ? "It was" : "They were"} saved before v{published?.version} published, and a
    draft carries the whole config — publishing {stale.length === 1 ? "it" : "one"} would revert
    settings that have moved since, not just apply the change it was saved for. Editing here and
    publishing a fresh patch is the normal path.
    {onOpen && <> <button className="btn small" onClick={onOpen}>See what it would take back</button></>}
  </Notice>;
}

export function SettingsHistory({ data, unsaved }: { data: AppSettingsData; unsaved: number }) {
  const published = data.versions.find((v) => v.status === "published");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<{ kind: "publish" | "rollback"; row: ConfigVersionRow } | null>(null);
  const [reason, setReason] = useState("");

  async function run() {
    if (!confirm) return;
    setBusy(true); setError(""); setNotice("");
    const { kind, row } = confirm;
    try {
      if (kind === "publish") await repo().publishConfig(row.version, reason.trim() || undefined);
      else await repo().rollbackConfig(row.version, reason.trim());
      invalidate("app-settings"); invalidate("audit"); invalidate("moderation-config"); invalidate("subscriptions");
      setConfirm(null); setReason("");
      toast(kind === "publish" ? `Draft v${row.version} published` : `Rolled back to v${row.version}'s values`,
        "Apps pick it up from the published config. The audit log below has before and after.");
      setNotice(kind === "publish"
        ? `Version ${row.version} is live, and it was re-validated on the way — a draft saved before a bound existed can't walk around it.`
        : `Version ${row.version}'s values are live again, written as a brand-new version. Nothing in between was deleted or rewritten.`);
    } catch (e) {
      // SQL names the offending key, including the pawcare.example refusal
      // for versions from before 0013. Show it rather than paraphrasing.
      setError(e instanceof Error ? e.message : String(e));
      setConfirm(null);
    } finally { setBusy(false); }
  }

  return <>
    {error && <Notice tone="red"><b>The database refused that.</b> {error}</Notice>}
    {notice && <Notice tone="teal">{notice}</Notice>}
    {unsaved > 0 && <Notice tone="amber">
      <b>You have {unsaved} unsaved change{unsaved === 1 ? "" : "s"} in the editor.</b> Publishing a
      draft or rolling back would move the ground under {unsaved === 1 ? "it" : "them"}, so both
      are paused here until you publish, draft or discard what you&apos;re holding. The bar at the
      bottom has all three.
    </Notice>}
    <StaleDraftWarning data={data} />

    <Card title="Version history" accent="#8B7CF6">
      <p className="muted small" style={{ marginTop: 0 }}>
        Nothing here gets rewritten. Publishing supersedes the old version, and a rollback copies
        an old version&apos;s values into a new one, so the trail always reads forwards. Versions
        from before the settings migration still carry <code>pawcare.example</code> placeholders,
        and publish re-validates — rolling back to one of those gets refused with exactly that
        explanation, which is the correct answer rather than a fault.
      </p>
      <Table head={["Version", "Status", "Created", "By", "Note", "Versus live", ""]}>
        {data.versions.map((v) => {
          const changes = versionChanges(v, published);
          const stale = isStale(v, published);
          const open = expanded === v.version;
          return <Fragment key={v.version}>
            <tr>
              <td><b>v{v.version}</b>
                {v.rolledBackFrom != null && <div className="muted small">rollback of v{v.rolledBackFrom}</div>}</td>
              <td>
                <Pill tone={v.status === "published" ? "green" : v.status === "draft" ? "amber" : "neutral"}>
                  {v.status === "published" ? "Live" : v.status}
                </Pill>
                {stale && <div style={{ marginTop: 4 }}><Pill tone="red">Stale</Pill></div>}
                {v.placeholder && !isDemoMode() && v.status !== "published" &&
                  <div style={{ marginTop: 4 }}><Pill tone="amber">Placeholders</Pill></div>}
              </td>
              <td className="small">{fmtAt(v.createdAt)}
                {v.publishedAt && v.publishedAt !== v.createdAt &&
                  <div className="muted small">published {fmtAt(v.publishedAt)}</div>}</td>
              <td className="small">{v.createdBy}</td>
              <td className="small">{v.note}</td>
              <td>
                {v.version === published?.version
                  ? <span className="muted small">This is what&apos;s live</span>
                  : changes.length
                    ? <span className="row">{changes.slice(0, 4).map((c) =>
                        <Pill key={c.path} tone="lilac">{c.field.label}</Pill>)}
                        {changes.length > 4 && <span className="muted small">+{changes.length - 4} more</span>}</span>
                    : <span className="muted small">No differences</span>}
              </td>
              <td><div className="row">
                {v.version !== published?.version && changes.length > 0 &&
                  <button className="btn small" onClick={() => setExpanded(open ? null : v.version)}>
                    {open ? "Hide" : "Compare"}
                  </button>}
                {v.status === "draft" &&
                  <button className="btn small primary" disabled={unsaved > 0}
                    title={unsaved > 0 ? "Publish, draft or discard your unsaved changes first" : undefined}
                    onClick={() => { setReason(""); setConfirm({ kind: "publish", row: v }); }}>
                    Publish draft
                  </button>}
                {v.status === "superseded" &&
                  <button className="btn small" disabled={unsaved > 0}
                    title={unsaved > 0 ? "Publish, draft or discard your unsaved changes first" : undefined}
                    onClick={() => { setReason(""); setConfirm({ kind: "rollback", row: v }); }}>
                    Roll back to this
                  </button>}
              </div></td>
            </tr>
            {open && published && <tr>
              <td colSpan={7} style={{ background: "#FFF9F1" }}>
                {stale && <Notice tone="red">
                  <b>Publishing v{v.version} would revert everything below that changed after it was
                  saved,</b> not just apply the change it was saved for. Read the whole table as
                  &ldquo;live now → what owners would get&rdquo;.
                </Notice>}
                <ChangeTable changes={changes} beforeLabel={`Live (v${published.version})`}
                  afterLabel={`v${v.version}`} />
              </td>
            </tr>}
          </Fragment>;
        })}
      </Table>
    </Card>
    <div style={{ height: 16 }} />
    <Card title="Audit — settings, switches and rate limits" accent="#1FA8A0">
      <p className="muted small" style={{ marginTop: 0 }}>
        Append-only, with the note that was typed at the time and the settings that actually
        moved. Nobody holds update or delete on this table, owner included, which is why
        there&apos;s no edit button anywhere near it.
      </p>
      <AuditList entries={data.audit} note={data.auditNote}
        empty="No settings changes in the log yet. Publish something and it lands here with before and after." />
    </Card>

    {confirm && (() => {
      const { kind, row } = confirm;
      const changes = versionChanges(row, published);
      const stale = isStale(row, published);
      return <Modal wide onClose={() => setConfirm(null)}
        title={kind === "publish" ? `Publish draft v${row.version}?` : `Roll back to v${row.version}'s values?`}>
        {stale && <Notice tone="red">
          <b>This draft predates what&apos;s live.</b> It holds the whole config from {fmtAt(row.createdAt)},
          so publishing it reverts every setting published since. The table below is the full
          effect, not just the change the draft was saved for.
        </Notice>}
        {row.placeholder && !isDemoMode() && <Notice tone="amber">
          <b>This version still carries <code>pawcare.example</code>.</b> Publish re-validates, so
          SQL will refuse it until those values are real or cleared. You can try it and read the
          refusal, or make the change you actually want in the editor instead.
        </Notice>}
        <p className="small" style={{ marginTop: 0 }}>
          {kind === "publish"
            ? "Owners get this from the published config. The current version stays in the history, superseded."
            : "This writes a new version carrying those values. It doesn't delete or rewrite anything in between, and deadlines already promised to people keep their own dates either way."}
        </p>
        <ChangeTable changes={changes} beforeLabel="Live now" afterLabel="After this" />
        <div className="field" style={{ marginTop: 14 }}>
          <label htmlFor="hist-reason">{kind === "rollback" ? "Why are we going back? (required)" : "Note for the audit log (optional — the draft's own note is used otherwise)"}</label>
          <input id="hist-reason" value={reason} onChange={(e) => setReason(e.target.value)}
            placeholder={kind === "rollback" ? "e.g. Support inbox isn't ready for those hours yet" : row.note} />
        </div>
        <div className="row">
          <button className="btn primary" disabled={busy || (kind === "rollback" && reason.trim().length < 5)}
            onClick={() => void run()}>
            {busy ? "Working…" : kind === "publish" ? `Yes, publish v${row.version}` : "Yes, roll back"}
          </button>
          <button className="btn" onClick={() => setConfirm(null)}>Cancel</button>
        </div>
      </Modal>;
    })()}
  </>;
}
